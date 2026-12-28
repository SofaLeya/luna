"""Install-over подписанных APK: 1.0.21 → кандидат. Синтетика, без uninstall/clear."""
import hashlib
import json
import os
import re
import subprocess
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
                  'echo WEBVIEW; ls -la /data/data/%s/app_webview 2>/dev/null; '
                  'echo PREFS; ls -la /data/data/%s/shared_prefs 2>/dev/null; '
                  'echo KEYS; grep -a -o "luna-[a-z0-9-]*" -R /data/data/%s/app_webview /data/data/%s/shared_prefs 2>/dev/null | sort | uniq' % (
                      APP, APP, APP, APP),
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


def airplane(on):
    adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'enable' if on else 'disable')
    time.sleep(2)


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
    print(adb('install', OLD_APK))
    grant()
    info = pkg()
    assert info['versionCode'] == 21 and info['versionName'] == '1.0.21', info
    launch()
    wait_text('Начать с нуля', timeout=50)
    print('UI_AFTER_OLD_LAUNCH')
    print(blob()[:1500])
    finish_pill()
    write_history()
    leave_draft()
    set_pin(PIN)
    download_copy()
    assert app_has(NOTE), 'история не записалась в WebView'
    assert app_has('luna-pin'), 'PIN не записался'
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
    assert app_has(NOTE), 'история пропала после install-over'
    tap_text('Запись')
    ui = wait_text('Заметка')
    assert DRAFT in ui or NOTE in ui, ui[:800]
    adb('shell', 'input', 'keyevent', '4')
    xml_after = notif_xml()
    assert xml_after.strip(), 'очередь напоминаний пуста после обновления'
    perms = pkg()['raw']
    assert 'POST_NOTIFICATIONS' in perms
    print('permissions-ok')

    airplane(True)
    force_stop()
    launch()
    time.sleep(3)
    airplane(False)
    force_stop()
    launch()
    enter_pin(PIN)
    wait_text('Сегодня')
    assert app_has(NOTE), 'история пропала после offline/reload'

    force_stop()
    adb('reboot')
    wait_boot()
    grant()
    launch()
    enter_pin(PIN)
    wait_text('Сегодня')
    assert app_has(NOTE), 'история пропала после reboot'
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
