"""Install-over подписанных APK: 1.0.21 → кандидат. Синтетика, без uninstall/clear."""
import hashlib
import json
import os
import re
import socket
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

APP = 'io.github.sofaleya.luna'
OLD_APK = os.environ['OLD_APK']
NEW_APK = os.environ['NEW_APK']
OLD_SHA = os.environ['OLD_SHA256']
NEW_SHA = os.environ['NEW_SHA256']
CERT = os.environ['CERT_SHA256']
NOTE = 'synth-hist-1021'
DRAFT = 'synth-draft-1021'
PIN = '2580'
PAGES_BUILD = os.environ.get('PAGES_BUILD', '')
PROXY_PORT = int(os.environ.get('PROXY_PORT', '18765'))
PAGES_HOST = 'sofaleya.github.io'
PROXY_SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pages-connect-proxy.py')
PROXY_PROC = None
WEBVIEW_FAIL = (
    'ERR_NAME_NOT_RESOLVED', 'ERR_PROXY_CONNECTION_FAILED', 'ERR_TUNNEL_CONNECTION_FAILED',
    'ERR_CONNECTION_REFUSED', 'ERR_CONNECTION_TIMED_OUT', 'ERR_ADDRESS_UNREACHABLE',
    'Webpage not available', 'Веб-страница недоступна', 'net::ERR_',
)
PROXY_LOG = '/tmp/luna-connect-proxy.log'


def run(args, check=True):
    return subprocess.run(args, check=check, text=True, capture_output=True)


def adb(*args, check=True):
    return run(['adb', *args], check=check).stdout


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 16), b''):
            h.update(chunk)
    return h.hexdigest()


def dump():
    adb('shell', 'uiautomator', 'dump', '/sdcard/luna-ui.xml')
    return ET.fromstring(adb('shell', 'cat', '/sdcard/luna-ui.xml'))


def nodes():
    return list(dump().iter('node'))


def blob():
    parts = []
    for n in nodes():
        parts.extend([n.get('text') or '', n.get('content-desc') or '', n.get('resource-id') or ''])
    return '\n'.join(parts)


def bounds_center(node):
    x1, y1, x2, y2 = map(int, re.findall(r'\d+', node.get('bounds')))
    return (x1 + x2) // 2, (y1 + y2) // 2


def tap_match(pred, timeout=25, label='element'):
    end = time.time() + timeout
    last = ''
    while time.time() < end:
        try:
            found = [n for n in nodes() if pred(n)]
        except Exception as e:
            last = str(e)
            time.sleep(0.6)
            continue
        if found:
            x, y = bounds_center(found[0])
            adb('shell', 'input', 'tap', str(x), str(y))
            time.sleep(0.4)
            return found[0]
        last = blob()[:800]
        time.sleep(0.6)
    raise AssertionError('Не найден %s\n%s' % (label, last))


def tap_text(text, timeout=25):
    return tap_match(lambda n: text in (n.get('text') or '') or text in (n.get('content-desc') or ''), timeout, text)


def wait_text(text, timeout=40):
    end = time.time() + timeout
    last = ''
    while time.time() < end:
        last = blob()
        if text in last:
            return last
        time.sleep(0.7)
    root()
    storage = adb('shell', 'sh', '-c',
                  'echo PREFS; cat /data/data/%s/shared_prefs/notif.xml 2>/dev/null; '
                  'echo STRINGS; strings /data/data/%s/app_webview/Default/Local\\ Storage/leveldb/* 2>/dev/null | head -40' % (
                      APP, APP),
                  check=False)
    raise AssertionError('Не дождались «%s»\n%s\n%s' % (text, last[:1200], storage[:2000]))


def type_ascii(value):
    adb('shell', 'input', 'text', value.replace(' ', '%s'))
    time.sleep(0.3)


def pkg():
    out = adb('shell', 'dumpsys', 'package', APP)
    code = re.search(r'versionCode=(\d+)', out)
    name = re.search(r'versionName=([^\s]+)', out)
    return {'versionCode': int(code.group(1)), 'versionName': name.group(1), 'raw': out}


def launch():
    adb('shell', 'am', 'start', '-W', '-n', APP + '/.MainActivity')
    time.sleep(1.5)


def force_stop():
    adb('shell', 'am', 'force-stop', APP)
    time.sleep(0.5)


def grant():
    adb('shell', 'pm', 'grant', APP, 'android.permission.POST_NOTIFICATIONS', check=False)
    adb('shell', 'appops', 'set', APP, 'SCHEDULE_EXACT_ALARM', 'allow', check=False)


def root():
    run(['adb', 'root'], check=False)
    time.sleep(1)
    run(['adb', 'wait-for-device'], check=False)


def app_has(marker):
    root()
    out = adb('shell', 'sh', '-c',
              "grep -a -R -F %s /data/data/%s/app_webview /data/data/%s/shared_prefs /data/data/%s/cache 2>/dev/null | head" % (
                  json.dumps(marker), APP, APP, APP),
              check=False)
    return marker in out


def share_files():
    root()
    out = adb('shell', 'sh', '-c', 'ls -1 /data/data/%s/cache/share 2>/dev/null || true' % APP, check=False)
    return [line.strip() for line in out.splitlines() if line.strip()]


def notif_xml():
    root()
    return adb('shell', 'cat', '/data/data/%s/shared_prefs/notif.xml' % APP, check=False)


def enter_pin(code):
    wait_text('введи код', timeout=20)
    for ch in code:
        tap_match(lambda n, d=ch: (n.get('text') or '') == d, 10, 'pin ' + ch)


def set_pin(code):
    tap_text('Настройки')
    tap_text('Безопасность')
    tap_text('Поставить код')
    wait_text('придумай 4 цифры')
    for ch in code:
        tap_match(lambda n, d=ch: (n.get('text') or '') == d, 10, 'new pin ' + ch)
    wait_text('повтори код')
    for ch in code:
        tap_match(lambda n, d=ch: (n.get('text') or '') == d, 10, 'repeat pin ' + ch)
    wait_text('Код включён')
    adb('shell', 'input', 'keyevent', '4')
    time.sleep(0.4)


def tap_edit(index=0):
    edits = [n for n in nodes() if (n.get('class') or '').endswith('EditText')]
    if len(edits) <= index:
        raise AssertionError('Нет поля ввода %s\n%s' % (index, blob()[:800]))
    x, y = bounds_center(edits[index])
    adb('shell', 'input', 'tap', str(x), str(y))
    time.sleep(0.3)


def finish_pill():
    wait_text('Начать с нуля', timeout=50)
    tap_text('Начать с нуля')
    tap_text('Пью КОК')
    tap_text('Далее')
    wait_text('Какие таблетки?')
    tap_edit(0)
    type_ascii('YarinaPlus')
    tap_text('Схема по инструкции препарата')
    tap_text('21 + 7 плацебо')
    tap_text('Далее')
    wait_text('Во сколько пьёшь?')
    tap_edit(0)
    type_ascii('2100')
    tap_edit(1)
    type_ascii('7')
    tap_text('Предыдущие таблетки этой пачки выпиты')
    tap_text('Начать')
    wait_text('Сегодня', timeout=30)


def write_history():
    tap_text('Запись')
    wait_text('Заметка')
    tap_text('Что важно запомнить об этом дне?')
    type_ascii(NOTE)
    tap_text('Сохранить запись')
    wait_text('Сегодня')


def leave_draft():
    tap_text('Запись')
    wait_text('Заметка')
    tap_text('Что важно запомнить об этом дне?')
    type_ascii(DRAFT)
    adb('shell', 'input', 'keyevent', '4')
    time.sleep(0.6)


def download_copy():
    tap_text('Настройки')
    tap_text('Синхронизация и копии')
    tap_text('Скачать копию')
    time.sleep(1.5)
    adb('shell', 'input', 'keyevent', '4')
    time.sleep(0.4)
    adb('shell', 'input', 'keyevent', '4')
    time.sleep(0.4)


def sh(cmd, check=False):
    return adb('shell', 'sh', '-c', cmd, check=check)


def wait_port(port, timeout=5):
    end = time.time() + timeout
    while time.time() < end:
        try:
            sock = socket.create_connection(('127.0.0.1', port), 0.3)
            sock.close()
            return
        except OSError:
            time.sleep(0.05)
    raise AssertionError('CONNECT-прокси не слушает 127.0.0.1:%s' % port)


def proxy_connect_probe(host, port, timeout=8):
    sock = socket.create_connection(('127.0.0.1', PROXY_PORT), timeout)
    try:
        sock.sendall(('CONNECT %s:%s HTTP/1.1\r\nHost: %s:%s\r\n\r\n' % (host, port, host, port)).encode())
        data = sock.recv(1024).decode('iso-8859-1', 'replace')
        return data.split('\r\n', 1)[0]
    finally:
        sock.close()


def emu_connect_probe(host='sofaleya.github.io', port=443):
    script = (
        "printf 'CONNECT %s:%s HTTP/1.1\\r\\nHost: %s:%s\\r\\n\\r\\n' | "
        "toybox nc -w 8 127.0.0.1 %d; echo EXIT:$?"
    ) % (host, port, host, port, PROXY_PORT)
    return sh(script)


def tunnel_start_host():
    global PROXY_PROC
    if PROXY_PROC is not None and PROXY_PROC.poll() is None:
        wait_port(PROXY_PORT)
        return
    log = open(PROXY_LOG, 'a')
    PROXY_PROC = subprocess.Popen(
        [sys.executable, PROXY_SCRIPT, '--bind', '127.0.0.1', '--port', str(PROXY_PORT)],
        stdout=log, stderr=subprocess.STDOUT, text=True)
    wait_port(PROXY_PORT)
    print('TUNNEL_HOST_UP', PROXY_PORT)


def tunnel_attach_device():
    adb('reverse', 'tcp:%d' % PROXY_PORT, 'tcp:%d' % PROXY_PORT)
    adb('shell', 'settings', 'put', 'global', 'http_proxy', '127.0.0.1:%d' % PROXY_PORT)
    print('TUNNEL_REVERSE', adb('reverse', '--list', check=False).strip())
    print('TUNNEL_HTTP_PROXY', adb('shell', 'settings', 'get', 'global', 'http_proxy', check=False).strip())


def tunnel_up():
    tunnel_start_host()
    tunnel_attach_device()


def tunnel_down():
    global PROXY_PROC
    adb('reverse', '--remove', 'tcp:%d' % PROXY_PORT, check=False)
    if PROXY_PROC is not None and PROXY_PROC.poll() is None:
        PROXY_PROC.terminate()
        try:
            PROXY_PROC.wait(timeout=3)
        except subprocess.TimeoutExpired:
            PROXY_PROC.kill()
            PROXY_PROC.wait(timeout=2)
    PROXY_PROC = None
    time.sleep(0.4)
    print('TUNNEL_DOWN reverse=', adb('reverse', '--list', check=False).strip())
    print('TUNNEL_DOWN proxy=', adb('shell', 'settings', 'get', 'global', 'http_proxy', check=False).strip())


def host_https_via_tunnel():
    out = run([
        'curl', '-fsS', '--max-time', '25', '--proxy', 'http://127.0.0.1:%d' % PROXY_PORT,
        'https://sofaleya.github.io/luna/'], check=False)
    html = out.stdout
    ok = out.returncode == 0 and ('luna-build' in html or 'Луна' in html)
    print('HOST_TUNNEL_HTTPS', 'OK' if ok else 'FAIL', 'exit', out.returncode, html[:120].replace('\n', ' '))
    if not ok:
        raise AssertionError('PREFLIGHT_FAIL host HTTPS через CONNECT-туннель: ' + out.stderr)
    denied = proxy_connect_probe('example.com', 443)
    print('HOST_TUNNEL_DENY_EXAMPLE', denied)
    if '403' not in denied:
        raise AssertionError('туннель пропустил чужой хост: ' + denied)
    allowed = proxy_connect_probe(PAGES_HOST, 443)
    print('HOST_TUNNEL_CONNECT_PAGES', allowed)
    if '200' not in allowed:
        raise AssertionError('CONNECT sofaleya.github.io не установился: ' + allowed)


def emu_tunnel_connect_ok():
    raw = emu_connect_probe()
    print('EMU_TUNNEL_CONNECT', raw)
    return '200' in raw and 'Connection Established' in raw


def assert_offline():
    host_dead = False
    try:
        socket.create_connection(('127.0.0.1', PROXY_PORT), 0.4).close()
    except OSError:
        host_dead = True
    emu = emu_connect_probe()
    print('OFFLINE_HOST_PROXY_DOWN', host_dead)
    print('OFFLINE_EMU_CONNECT', emu)
    reverse = adb('reverse', '--list', check=False)
    print('OFFLINE_REVERSE', reverse.strip())
    if (not host_dead) or ('200' in emu and 'Connection Established' in emu) or ('tcp:%d' % PROXY_PORT in reverse):
        raise AssertionError('OFFLINE_FAIL туннель ещё доступен, историю не проверяли')
    print('OFFLINE_OK сеть через туннель отсутствует')


def webview_blob_fail(text):
    return next((m for m in WEBVIEW_FAIL if m.lower() in text.lower()), None)


def wait_old_webview_pages():
    end = time.time() + 55
    last = ''
    while time.time() < end:
        last = blob()
        fail = webview_blob_fail(last)
        if fail:
            raise AssertionError('PREFLIGHT_FAIL WebView 1.0.21 не открыл Pages: %s\n%s' % (fail, last[:1200]))
        if any(mark in last for mark in ('Начать с нуля', 'Сегодня', 'нет установленного профиля')):
            print('WEBVIEW_PAGES_OK')
            print(last[:1500])
            return last
        time.sleep(0.7)
    raise AssertionError('PREFLIGHT_FAIL WebView 1.0.21 не показал Pages\n' + last[:1200])


def preflight():
    print('EMU_PROXY_ROUTE')
    print('http_proxy', adb('shell', 'settings', 'get', 'global', 'http_proxy', check=False).strip())
    print(adb('reverse', '--list', check=False))
    host_https_via_tunnel()
    if not emu_tunnel_connect_ok():
        raise AssertionError(
            'PREFLIGHT_FAIL эмулятор не открыл CONNECT через adb reverse; UI и install-over не запускались.\n'
            + emu_connect_probe()
        )
    print('PREFLIGHT_TUNNEL_OK')


def visible_day():
    tap_text('Запись')
    return wait_text('Заметка')


def wait_boot():
    adb('wait-for-device')
    for _ in range(60):
        if adb('shell', 'getprop', 'sys.boot_completed').strip() == '1':
            return
        time.sleep(2)
    raise AssertionError('emulator did not finish boot')


def assert_identity():
    assert sha256(OLD_APK) == OLD_SHA, sha256(OLD_APK)
    assert sha256(NEW_APK) == NEW_SHA, sha256(NEW_APK)
    print('SHA256 old', OLD_SHA)
    print('SHA256 new', NEW_SHA)
    print('CERT', CERT)


def main():
    assert_identity()
    print('PAGES_BUILD', PAGES_BUILD)
    tunnel_up()
    preflight()
    print(adb('install', OLD_APK))
    grant()
    info = pkg()
    assert info['versionCode'] == 21 and info['versionName'] == '1.0.21', info
    launch()
    wait_old_webview_pages()
    print('UI_AFTER_OLD_LAUNCH')
    print(blob()[:1500])
    if 'Начать с нуля' not in blob():
        wait_text('Начать с нуля', timeout=50)
    finish_pill()
    write_history()
    ui = visible_day()
    assert NOTE in ui, 'история не видна до обновления\n' + ui[:800]
    adb('shell', 'input', 'keyevent', '4')
    time.sleep(0.4)
    leave_draft()
    ui = visible_day()
    assert DRAFT in ui, 'черновик не виден до обновления\n' + ui[:800]
    adb('shell', 'input', 'keyevent', '4')
    time.sleep(0.4)
    set_pin(PIN)
    download_copy()
    xml = notif_xml()
    assert 'notif' in xml or 'items' in xml or 'state' in xml, xml[:400]
    before_share = share_files()
    print('share-before-update', before_share)
    force_stop()

    print(adb('install', '-r', NEW_APK))
    grant()
    info = pkg()
    assert info['versionCode'] == 56 and info['versionName'] == '1.0.56', info
    launch()
    enter_pin(PIN)
    wait_text('Сегодня')
    ui = visible_day()
    assert DRAFT in ui, 'черновик не виден после install-over\n' + ui[:800]
    adb('shell', 'input', 'keyevent', '4')
    time.sleep(0.4)
    xml_after = notif_xml()
    assert xml_after.strip(), 'очередь напоминаний пуста после обновления'
    perms = pkg()['raw']
    assert 'POST_NOTIFICATIONS' in perms
    print('permissions-ok')

    tunnel_down()
    assert_offline()
    ui = visible_day()
    assert DRAFT in ui or NOTE in ui, 'история/черновик не видны при выключенной сети\n' + ui[:800]
    adb('shell', 'input', 'keyevent', '4')
    tunnel_up()
    preflight()
    force_stop()
    launch()
    enter_pin(PIN)
    wait_text('Сегодня')
    ui = visible_day()
    assert DRAFT in ui, 'черновик не виден после offline/reload\n' + ui[:800]
    adb('shell', 'input', 'keyevent', '4')

    force_stop()
    adb('reboot')
    wait_boot()
    tunnel_up()
    preflight()
    grant()
    launch()
    enter_pin(PIN)
    wait_text('Сегодня')
    ui = visible_day()
    assert DRAFT in ui, 'черновик не виден после reboot\n' + ui[:800]
    adb('shell', 'input', 'keyevent', '4')
    assert notif_xml().strip(), 'напоминания пропали после reboot'

    download_copy()
    created = share_files()
    print('share-after-update', created)
    tap_text('Настройки')
    tap_text('Безопасность')
    tap_text('Удалить всю локальную историю и копии без восстановления')
    tap_text('Подтвердить')
    time.sleep(2)
    left = share_files()
    print('share-after-wipe', left)
    assert not left, left
    print('INSTALL_OVER_PASS')


if __name__ == '__main__':
    main()
