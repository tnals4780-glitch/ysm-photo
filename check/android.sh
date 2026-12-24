#!/bin/bash
# 안드로이드 에뮬레이터의 진짜 크롬으로 돌린다. 크롬 버전에 맞는 드라이버를 이 컴퓨터(깃허브)에서만 받는다.
adb reverse tcp:8080 tcp:8080
adb shell getprop ro.build.version.release; adb shell wm size
v=$(adb shell dumpsys package com.android.chrome | grep -m1 versionName | sed 's/.*=//' | tr -d '\r'); major=${v%%.*}; echo "안드로이드 크롬 $v"
[ -z "$major" ] && { echo "크롬이 없다"; adb shell pm list packages | grep -i -E 'chrome|browser|webview'; exit 1; }
if [ "$major" -ge 115 ]; then
  url=$(curl -s https://googlechromelabs.github.io/chrome-for-testing/latest-versions-per-milestone-with-downloads.json | jq -r ".milestones[\"$major\"].downloads.chromedriver[] | select(.platform==\"linux64\").url")
else
  url=https://chromedriver.storage.googleapis.com/$(curl -s https://chromedriver.storage.googleapis.com/LATEST_RELEASE_$major)/chromedriver_linux64.zip
fi
echo "$url"; curl -sLo /tmp/cd.zip "$url" && unzip -oq /tmp/cd.zip -d /tmp/cd && export CHROMEDRIVER=$(find /tmp/cd -name chromedriver -type f | head -1)
adb shell pm grant com.android.chrome android.permission.CAMERA; adb shell pm grant com.android.chrome android.permission.WRITE_EXTERNAL_STORAGE 2>/dev/null
mkdir -p "out/$1"; adb logcat -v time > "out/$1/logcat.txt" & (while sleep 5; do echo "$(date +%T) $(free -m | awk 'NR==2{print "남은 메모리 "$7"MB"}') $(uptime | sed 's/.*average/부하/')"; done > "out/$1/memory.txt") &
node check/device.mjs "$1"; code=$?; sudo dmesg | tail -15 > "out/$1/dmesg.txt"
adb exec-out screencap -p > "out/$1/99-device.png"; adb shell ls -l /sdcard/Download/
kill %1 %2 2>/dev/null; exit $code
