#!/usr/bin/env bash
# Store screenshots (1080x1920, no banner).
PKG=com.anuragstpl.elevatorrush
source "$(dirname "$0")/${SMOKE_HEAD:-head.sh}"
source "$(dirname "$0")/${STORE_HEAD:-store-head.sh}"
store_setup
for i in 1 2 3 4 5 6 7 8 9; do js "__g.autoRush(1)"; done
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,1500)); return 'ok'})()"
sshot 1-title 1
js "__g.autoRush(0.8, 40)"
sshot 2-rush 0
js "__g.autoRush(1)"
sshot 3-report 1
js "__g.autoRush(0.7, 55)"
sshot 4-busy-tower 0
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,800)); [...document.querySelectorAll('button')].find(b=>b.textContent.includes('Towers')).click(); await new Promise(r=>setTimeout(r,1200)); return 'ok'})()"
sshot 5-towers 1
finish
