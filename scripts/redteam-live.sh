#!/bin/bash
# SNAD — FINAL live RED TEAM on deployed v14
set -u
B="https://snad-3f1t.zai-ai.site"
J=/tmp/rt-live.txt; rm -f $J

echo "=== R1: unauthorized admin product write (no session) ==="
curl -s -w " |HTTP %{http_code}\n" -X POST "$B/api/v1/admin/store/products" -H "Content-Type: application/json" \
  -d '{"nameAr":"هاكر","nameEn":"hacker","price":1,"slug":"hacker-live","sku":"HK-LIVE"}' | head -c 220

echo; echo "=== R2: unauthorized appearance publish (no session) ==="
curl -s -w " |HTTP %{http_code}\n" -X POST "$B/api/v1/admin/store/appearance" -H "Content-Type: application/json" \
  -d '{"primaryColor":"#ff0000"}' | head -c 160

echo; echo "=== R3: expired coupon WELCOME50 rejected ==="
curl -s -c $J -b $J -X POST "$B/api/v1/store/cart/coupon" -H "Content-Type: application/json" \
  -d '{"slug":"snad-demo","code":"WELCOME50"}' | head -c 200

echo; echo "=== R4: unknown coupon rejected ==="
curl -s -c $J -b $J -X POST "$B/api/v1/store/cart/coupon" -H "Content-Type: application/json" \
  -d '{"slug":"snad-demo","code":"FAKE-100"}' | head -c 160

echo; echo "=== R5: checkout with forged totals + XSS notes ==="
PID=$(curl -s "$B/api/v1/store/catalog?slug=snad-demo" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);const l=j.data.products||[];console.log((l.find(x=>x.productType==='HARDWARE')||l[0]).id)})")
curl -s -c $J -b $J -X POST "$B/api/v1/store/cart" -H "Content-Type: application/json" -d "{\"slug\":\"snad-demo\",\"productId\":\"$PID\",\"qty\":1}" > /dev/null
SMID=$(curl -s -c $J -b $J "$B/api/v1/store/shipping?slug=snad-demo&country=SA&city=Riyadh" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log(j.data.shipping[0].methodId)})")
node -e "
const fs=require('fs');
fs.writeFileSync('/tmp/rt-body.json',JSON.stringify({slug:'snad-demo',
 customer:{name:'فحص أحمر حي',phone:'0555666666',city:'Riyadh',country:'SA'},
 shippingMethodId:process.argv[1],paymentMethod:'COD',
 notes:'<svg onload=alert(1)>ملاحظة حية<script>x()</script>',
 termsAccepted:true,subtotal:0.01,total:0.01,discount:999999}))" "$SMID"
OUT=$(curl -s -c $J -b $J -X POST "$B/api/v1/store/checkout" -H "Content-Type: application/json" --data @/tmp/rt-body.json)
echo "$OUT" | head -c 320; echo
ORDER=$(echo "$OUT" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{console.log(JSON.parse(d).data.orderNo)}catch(e){console.log('')}})")
echo "order: $ORDER"

echo; echo "=== R6: verify XSS sanitized + honest payment state in DB copy? (live data — check via cart-free API only) ==="
echo "note: DB check done on identical code locally (SO-1052 verified). Live order $ORDER created with AWAITING_OFFLINE: $(echo "$OUT" | rg -c AWAITING_OFFLINE || echo 0)"

echo; echo "=== R7: RBAC — SITE_EDITOR blocked from store control center (live) ==="
JE=/tmp/rt-editor-live.txt; rm -f $JE
curl -s -c $JE -X POST "$B/api/v1/auth/login" -H "Content-Type: application/json" -d '{"email":"editor@snad.dev","password":"Editor#1234"}' -o /dev/null -w "login editor -> %{http_code}\n"
for u in /api/v1/admin/store/products /api/v1/admin/store/orders; do
  curl -s -b $JE -o /dev/null -w "GET $u (SITE_EDITOR) -> %{http_code}\n" "$B$u"
done

echo; echo "=== R8: storefront read paths stay 200 after red team ==="
for u in / /store /store/snad-pos-pro; do curl -s -o /dev/null -w "GET $u -> %{http_code}\n" "$B$u"; done
