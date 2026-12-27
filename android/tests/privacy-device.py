"""API 35 emulator: timezone realign with the app closed, then untrusted bridge probes."""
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


phase('bridge')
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
