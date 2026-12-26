#!/bin/bash
# the tracker on an emulated phone: setup screen, the ring (locked screen, stop, 2 minutes), the self-update
API=$1; P=com.threepyramids.tracker
say() { echo "@@ $*"; }
ver() { adb shell dumpsys package $P | grep -m1 versionCode | sed 's/.*versionCode=\([0-9]*\).*/\1/'; }
ui() { adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb shell cat /sdcard/u.xml | grep -o 'text="[^"]*"' | grep -v 'text=""' | tr '\n' ' '; }
tap() { adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; B=$(adb shell cat /sdcard/u.xml | tr '>' '\n' | grep -F "$1" | grep -o 'bounds="[^"]*"' | head -1 | grep -o '[0-9]*' | tr '\n' ' '); set -- $B; [ -z "$4" ] && return 1; adb shell input tap $((($1+$3)/2)) $((($2+$4)/2)); }
ringing() { adb shell dumpsys notification --noredact | grep -c "NotificationRecord.*pkg=$P.*id=77"; }
send() { adb shell "am broadcast -a com.google.android.c2dm.intent.RECEIVE -n $P/com.google.firebase.iid.FirebaseInstanceIdReceiver --es google.message_id m$RANDOM --es ring 1 --es type $1 --es title 'مشوار جديد' --es body 'المطار 9:00' --es link https://3pyramidstravel-dev.github.io/tp-driver/driver/" | tail -1; }
adb root >/dev/null; sleep 4; adb wait-for-device; adb logcat -c
adb install -r old.apk | tail -1; say "installed version $(ver)"
[ $API -ge 33 ] && adb shell pm grant $P android.permission.POST_NOTIFICATIONS
adb shell dumpsys deviceidle whitelist +$P >/dev/null
adb shell "am start -W -a android.intent.action.VIEW -d 'tptrack://setup?uid=u1&rt=r1&key=k1&pid=p1&mode=ring'" | grep -E 'Status|Error'; sleep 6
say "SCREEN $(ui)"
adb shell input keyevent 3; sleep 2
say "--- ring, screen on"; send mission; sleep 5; say "notification $(ringing)"; adb shell dumpsys audio | grep -iE "USAGE_ALARM.*(started|state:started)" | head -2; say "SCREEN $(ui | head -c 300)"
adb shell am broadcast -n $P/.Tick -a ringstop >/dev/null; sleep 3; say "after stop: notification $(ringing)"
say "--- ring, screen locked"; adb shell input keyevent 26; sleep 3; adb shell dumpsys power | grep -m1 mWakefulness=; send mission; T0=$(date +%s); sleep 7
adb shell dumpsys power | grep -m1 mWakefulness=; say "top: $(adb shell dumpsys activity activities | grep -m1 -E 'ResumedActivity|topResumed')"; say "SCREEN $(ui | head -c 400)"
adb shell dumpsys audio | grep -iE "USAGE_ALARM" | grep -i started | head -2
while [ "$(ringing)" != "0" ] && [ $(( $(date +%s) - T0 )) -lt 200 ]; do sleep 5; done; say "stopped by itself after $(( $(date +%s) - T0 )) s, notification $(ringing)"
say "--- self update from $(ver)"; adb shell appops set $P REQUEST_INSTALL_PACKAGES allow; adb shell input keyevent 82; sleep 2
adb shell am start -W -a android.intent.action.VIEW -d tptrack://update | grep -E 'Status|Error'
for i in $(seq 1 14); do sleep 5; V=$(ver); [ "$V" != "1" ] && break; [ $((i%4)) = 0 ] && say "SCREEN $(ui | head -c 300)"; tap 'text="Update"' && say "pressed Android's Update"; done
say "version now $(ver)"; adb shell dumpsys package $P | grep -m1 installerPackageName; sleep 6; say "notes: $(adb shell dumpsys notification --noredact | grep -A25 "pkg=$P.*id=78" | grep -m1 'android.title')"
say "--- crashes"; adb logcat -d | grep -A12 -E "FATAL EXCEPTION|AndroidRuntime.*$P" | head -40; adb logcat -d | grep -iE "FirebaseMessaging|FirebaseApp|FirebaseInit" | head -8
exit 0
