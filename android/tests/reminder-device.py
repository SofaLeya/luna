"""Fresh CI emulator. Tap the real notification after instrumentation exits."""
import json
import re
import subprocess
import time
import xml.etree.ElementTree as ET

APP = 'io.github.sofaleya.luna'


def adb(*args):
    return subprocess.check_output(['adb', *args], text=True)


def phase(name):
    result = adb('shell', 'am', 'instrument', '-w', '-e', 'phase', name,
                 APP + '.test/' + APP + '.ReminderInstrumentation')
    assert 'result=PASS' in result, result


def tap_action():
    adb('shell', 'cmd', 'statusbar', 'expand-notifications')
    for attempt in range(12):
        adb('shell', 'uiautomator', 'dump', '/sdcard/luna-ui.xml')
        xml = ET.fromstring(adb('shell', 'cat', '/sdcard/luna-ui.xml'))
        for node in xml.iter('node'):
            if 'выпила' in node.get('text', '').lower():
                x, y, right, bottom = map(int, re.findall(r'\d+', node.get('bounds')))
                adb('shell', 'input', 'tap', str((x + right)//2), str((y + bottom)//2))
                return
        if attempt in (2, 5, 8):
            for node in xml.iter('node'):
                if node.get('resource-id', '').endswith('/expand_button'):
                    x, y, right, bottom = map(int, re.findall(r'\d+', node.get('bounds')))
                    adb('shell', 'input', 'tap', str((x + right)//2), str((y + bottom)//2))
        time.sleep(1)
    raise AssertionError('Action missing from notification shade: ' + ET.tostring(xml, encoding='unicode'))


phase('seed')
# Let AlarmManager deliver before evicting the process, without force-stopping the package.
for _ in range(60):
    if '2026-11-20/2026-11-01/20//active' in adb('shell', 'dumpsys', 'notification'):
        break
    time.sleep(1)
else:
    raise AssertionError('Alarm did not post the notification')
adb('shell', 'input', 'keyevent', 'HOME')
adb('shell', 'am', 'kill', APP)
assert subprocess.run(['adb', 'shell', 'pidof', APP]).returncode != 0
tap_action()
for _ in range(30):
    prefs = ET.fromstring(adb('shell', 'run-as', APP, 'cat', 'shared_prefs/notif.xml'))
    state = json.loads(prefs.find("string[@name='state']").text)
    if '2026-11-20' in state['taken']:
        break
    time.sleep(1)
else:
    raise AssertionError('Receiver did not persist the mark')
assert APP not in adb('shell', 'dumpsys', 'activity', 'activities').partition('mResumedActivity:')[2].split('\n')[0]
adb('reboot')
adb('wait-for-device')
for _ in range(150):
    if adb('shell', 'getprop', 'sys.boot_completed').strip() == '1':
        break
    time.sleep(1)
adb('shell', 'input', 'keyevent', '82')
phase('verify')
