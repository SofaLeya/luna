"""API 35 emulator: production bridge, mock OAuth, then delivered primary across timezone."""
import json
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


def items():
    prefs = ET.fromstring(adb('shell', 'run-as', APP, 'cat', 'shared_prefs/notif.xml'))
    node = prefs.find("string[@name='items']")
    return json.loads(node.text if node is not None and node.text else '[]')


# reminder-device leaves a taken mark; after 21:00 UTC that civil day can differ
# from Moscow. Start privacy from a clean package so delivery owns the only dose.
adb('shell', 'pm', 'clear', APP)
adb('shell', 'pm', 'grant', APP, 'android.permission.POST_NOTIFICATIONS')
# After reboot the emulator is often UTC. Pin Moscow so a civil-date split
# after 21:00 UTC cannot make today() jump between setup and delivery.
adb('shell', 'cmd', 'alarm', 'set-timezone', 'Europe/Moscow')
time.sleep(1)
phase('bridge')
phase('oauth-restart')
before = items()
adb('shell', 'cmd', 'alarm', 'set-timezone', 'Europe/London')
time.sleep(2)
after = items()
if before:
    assert after, 'timezone change dropped the reminder queue'
    for old, new in zip(before, after):
        if old.get('id', '').startswith(('p', 'l', 'b')):
            assert old.get('id') == new.get('id')
adb('shell', 'am', 'force-stop', APP)
adb('shell', 'cmd', 'alarm', 'set-timezone', 'Europe/Moscow')
time.sleep(2)

phase('deliver')
taken = json.loads(ET.fromstring(adb('shell', 'run-as', APP, 'cat', 'shared_prefs/notif.xml'))
                   .find("string[@name='state']").text)['taken']
queued = items()
assert any(item.get('id', '').startswith('p2') and len(item.get('id', '')) == 12 for item in queued), queued
adb('shell', 'cmd', 'alarm', 'set-timezone', 'Pacific/Honolulu')
time.sleep(2)
try:
    now = int(adb('shell', 'date', '+%s').strip())
    adb('shell', 'cmd', 'alarm', 'set-time', str((now - 3600) * 1000))
except Exception:
    pass
time.sleep(2)
phase('reopen')
after = json.loads(ET.fromstring(adb('shell', 'run-as', APP, 'cat', 'shared_prefs/notif.xml'))
                   .find("string[@name='state']").text)
assert after['taken'] == taken, 'timezone/TIME_SET changed dose marks'
assert any(item.get('id', '').startswith('p2') and len(item.get('id', '')) == 12 for item in items()), items()
phase('snooze')
active = json.loads(ET.fromstring(adb('shell', 'run-as', APP, 'cat', 'shared_prefs/notif.xml'))
                    .find("string[@name='active']").text)
wake = next(rec['wake'] for rec in active.values() if rec.get('deferred'))
try:
    now = int(adb('shell', 'date', '+%s').strip())
    adb('shell', 'cmd', 'alarm', 'set-time', str((now - 3600) * 1000))
except Exception:
    pass
time.sleep(2)
phase('snooze-keep')
active = json.loads(ET.fromstring(adb('shell', 'run-as', APP, 'cat', 'shared_prefs/notif.xml'))
                    .find("string[@name='active']").text)
assert any(rec.get('deferred') and rec.get('wake') == wake for rec in active.values()), active
after = json.loads(ET.fromstring(adb('shell', 'run-as', APP, 'cat', 'shared_prefs/notif.xml'))
                   .find("string[@name='state']").text)
assert after['taken'] == taken, 'snooze/TIME_SET changed dose marks'
adb('shell', 'am', 'force-stop', APP)
adb('shell', 'cmd', 'alarm', 'set-timezone', 'Europe/Moscow')
time.sleep(2)
