#!/usr/bin/env python3
"""HTTPS CONNECT-туннель: только sofaleya.github.io:443, DNS на host, без MITM."""
import argparse
import select
import socket
import subprocess
import sys
import threading
import time

ALLOWED_HOST = 'sofaleya.github.io'
ALLOWED_PORT = 443
DEFAULT_PORT = 18765


def parse_connect(header_bytes):
    text = header_bytes.decode('iso-8859-1', 'replace')
    first = text.split('\r\n', 1)[0]
    parts = first.split()
    if len(parts) < 2 or parts[0].upper() != 'CONNECT':
        return None
    target = parts[1]
    if target.startswith('['):
        return None
    if ':' not in target:
        return None
    host, port_s = target.rsplit(':', 1)
    try:
        port = int(port_s)
    except ValueError:
        return None
    return host.lower().rstrip('.'), port


def allowed(host, port):
    return host == ALLOWED_HOST and port == ALLOWED_PORT


def dial(host, port, timeout=15):
    last = None
    for family, socktype, proto, _, addr in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM):
        sock = socket.socket(family, socktype, proto)
        sock.settimeout(timeout)
        try:
            sock.connect(addr)
            sock.settimeout(None)
            return sock, addr
        except OSError as e:
            last = e
            sock.close()
    raise OSError('не удалось соединиться с %s:%s: %s' % (host, port, last))


def splice(left, right):
    sockets = [left, right]
    try:
        while True:
            readable, _, exceptional = select.select(sockets, [], sockets, 120)
            if exceptional or not readable:
                return
            for src in readable:
                dst = right if src is left else left
                data = src.recv(65536)
                if not data:
                    return
                dst.sendall(data)
    finally:
        for sock in (left, right):
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            sock.close()


def handle(client):
    upstream = None
    try:
        client.settimeout(20)
        buf = b''
        while b'\r\n\r\n' not in buf:
            chunk = client.recv(4096)
            if not chunk:
                return
            buf += chunk
            if len(buf) > 16384:
                client.sendall(b'HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
                return
        parsed = parse_connect(buf)
        if not parsed:
            print('PROXY_DENY not-connect', flush=True)
            client.sendall(b'HTTP/1.1 405 Method Not Allowed\r\nConnection: close\r\n\r\n')
            return
        host, port = parsed
        if not allowed(host, port):
            print('PROXY_DENY', host, port, flush=True)
            client.sendall(b'HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
            return
        upstream, addr = dial(host, port)
        print('PROXY_CONNECT', host, port, addr, flush=True)
        client.sendall(b'HTTP/1.1 200 Connection Established\r\n\r\n')
        leftover = buf.split(b'\r\n\r\n', 1)[1]
        if leftover:
            upstream.sendall(leftover)
        client.settimeout(None)
        splice(client, upstream)
        upstream = None
        client = None
    except Exception as e:
        print('PROXY_ERR', e, flush=True)
        try:
            client.sendall(b'HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n')
        except Exception:
            pass
    finally:
        if client is not None:
            try:
                client.close()
            except OSError:
                pass
        if upstream is not None:
            try:
                upstream.close()
            except OSError:
                pass


def serve(bind, port):
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind((bind, port))
    server.listen(32)
    print('PROXY_LISTEN %s:%s allow %s:%s' % (bind, port, ALLOWED_HOST, ALLOWED_PORT), flush=True)
    while True:
        client, _ = server.accept()
        threading.Thread(target=handle, args=(client,), daemon=True).start()


def wait_listen(port, timeout=5):
    end = time.time() + timeout
    while time.time() < end:
        try:
            sock = socket.create_connection(('127.0.0.1', port), 0.3)
            sock.close()
            return
        except OSError:
            time.sleep(0.05)
    raise SystemExit('прокси не слушает порт %s' % port)


def self_test(port):
    proc = subprocess.Popen(
        [sys.executable, __file__, '--bind', '127.0.0.1', '--port', str(port)],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        wait_listen(port)
        ok = subprocess.run(
            ['curl', '-fsS', '--max-time', '25', '--proxy', 'http://127.0.0.1:%s' % port,
             'https://sofaleya.github.io/luna/'],
            check=False, text=True, capture_output=True)
        if ok.returncode != 0:
            raise SystemExit('HOST_TUNNEL_HTTPS_FAIL\n' + ok.stderr)
        if 'luna-build' not in ok.stdout and 'Луна' not in ok.stdout:
            raise SystemExit('HOST_TUNNEL_HTTPS_EMPTY')
        deny = subprocess.run(
            ['curl', '-sS', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', '10',
             '--proxy', 'http://127.0.0.1:%s' % port, 'https://example.com/'],
            check=False, text=True, capture_output=True)
        if deny.stdout.strip() not in ('403', '000'):
            raise SystemExit('HOST_TUNNEL_ALLOWLIST_FAIL code=%s err=%s' % (deny.stdout, deny.stderr))
        print('HOST_TUNNEL_OK tls-verified pages, example.com denied')
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            proc.kill()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--bind', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=DEFAULT_PORT)
    parser.add_argument('--self-test', action='store_true')
    args = parser.parse_args()
    if args.self_test:
        self_test(args.port)
        return
    serve(args.bind, args.port)


if __name__ == '__main__':
    main()
