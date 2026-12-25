#!/usr/bin/env bash
# Smoke test on an emulator: three rushes with the autopilot (the first tower), a look at the
# next tower mid-rush, back to the title.
PKG=com.anuragstpl.elevatorrush
source "$(dirname "$0")/${SMOKE_HEAD:-head.sh}"
shot 01-title
connect
js "JSON.stringify({banner: getComputedStyle(document.documentElement).getPropertyValue('--banner'), top: getComputedStyle(document.documentElement).getPropertyValue('--top'), text: __g.text().slice(0,60)})"
js "__g.autoRush(1, 20)"
shot 02-rush
js "__g.autoRush(1)"
shot 03-report
js "__g.autoRush(1)"
shot 04-report-2
js "__g.autoRush(1)"
shot 05-report-3
js "__g.autoRush(1, 25)"
shot 06-tower-2
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,1500)); return __g.core('state',{})})()"
shot 07-title
finish
