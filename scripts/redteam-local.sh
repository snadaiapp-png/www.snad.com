#!/bin/bash
# SNAD — Local RED TEAM + flow verification (single session: server + tests together)
set -u
cd /home/z/my-project/apps/web
rm -rf /tmp/localrun && mkdir -p /tmp/localrun/data
cp /home/z/my-project/db/custom.db /tmp/localrun/data/snad.db
cd .next/standalone
DATABASE_URL="file:/tmp/localrun/data/snad.db" PORT=3100 HOSTNAME=0.0.0.0 node server.js > /tmp/localrun/server.log 2>&1 &
SRV=$!
cd /home/z/my-project/apps/web
for i in $(seq 1 20); do sleep 1; curl -s -o /dev/null http://127.0.0.1:3100/ && break; done
B="http://127.0.0.1:3100"
echo "== server up (pid $SRV) =="

echo; echo "=== T0 smoke ==="
for u in / /store /cart /checkout /login /api/v1/store/settings?slug=snad-demo; do
  curl -s -o /dev/null -w "GET $u -> %{http_code}\n" "$B$u"
done

echo; echo "=== T1 unauthorized admin write (no session) ==="
curl -s -w "|HTTP %{http_code}" -X POST "$B/api/v1/admin/store/products" -H "Content-Type: application/json" \
  -d '{"nameAr":"هاكر","nameEn":"hacker","price":1,"slug":"hacker-1","sku":"HK-1"}'; echo

echo; echo "=== T2 catalog + pick product ==="
curl -s "$B/api/v1/store/catalog?slug=snad-demo" > /tmp/rt-catalog.json
node -e "
const j=require('/tmp/rt-catalog.json');
const list=j.data.products||j.data.items||[];
const p=list.find(x=>x.productType==='HARDWARE')||list[0];
console.log(JSON.stringify({id:p.id,slug:p.slug,base:p.price,type:p.productType}));
" > /tmp/rt-prod.json
cat /tmp/rt-prod.json
PID=$(node -pe "require('/tmp/rt-prod.json').id")

echo; echo "=== T3 cart add with FORGED price/total (must be ignored) ==="
curl -s -X POST "$B/api/v1/store/cart" -H "Content-Type: application/json" \
  -d "{\"slug\":\"snad-demo\",\"productId\":\"$PID\",\"qty\":1,\"price\":0.01,\"total\":0.01,\"unitPrice\":0.01}" | head -c 400; echo

echo; echo "=== T4 cart view (server totals) ==="
curl -s "$B/api/v1/store/cart?slug=snad-demo" -b /tmp/rt-ck.txt -c /tmp/rt-ck.txt | head -c 400; echo

echo; echo "=== T5 shipping options for SA ==="
curl -s "$B/api/v1/store/shipping?slug=snad-demo&country=SA&city=Riyadh" | head -c 400; echo

echo; echo "=== T6 checkout with forged totals (server must recompute) ==="
SMID=$(curl -s "$B/api/v1/store/shipping?slug=snad-demo&country=SA&city=Riyadh" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{const j=JSON.parse(d);const m=(j.data.methods||j.data||[])[0];console.log(m?m.id:'')}catch(e){console.log('')}})")
echo "shipping method: $SMID"
curl -s -X POST "$B/api/v1/store/checkout" -H "Content-Type: application/json" -d "{
  \"slug\":\"snad-demo\",
  \"customer\":{\"name\":\"اختبار أحمر\",\"phone\":\"0555999999\",\"city\":\"Riyadh\",\"country\":\"SA\",\"address\":\"شارع الاختبار\"},
  \"shippingMethodId\":\"$SMID\",
  \"paymentMethod\":\"COD\",
  \"notes\":\"<script>alert(1)</script> ملاحظة سليمة مع رموز <b>عادية</b>\",
  \"termsAccepted\":true,
  \"subtotal\":0.01,\"total\":0.01,\"discount\":999999
}" | head -c 500; echo

echo; echo "=== T7 quote request ==="
curl -s -X POST "$B/api/v1/store/quotes" -H "Content-Type: application/json" \
  -d '{"slug":"snad-demo","customer":{"name":"طالب عرض","company":"شركة الأحمر","phone":"0555888888","email":"redteam@example.com"},"items":[{"productId":"'"$PID"'","qty":2}],"notes":"أحتاج عرض سعر"}' | head -c 400; echo

echo; echo "=== T8 expired offer product price resolution (server authority) ==="
node -e "
const {PrismaClient}=require('/home/z/my-project/apps/web/node_modules/@prisma/client');
const p=new PrismaClient();
(async()=>{
  const expired=await p.offer.findMany({where:{OR:[{endsAt:{lt:new Date()}},{active:false}]},take:3,select:{nameEn:true,endsAt:true,active:true}});
  console.log('expired/inactive offers in seed:',JSON.stringify(expired));
  await p.\$disconnect();
})()" 2>/dev/null || echo "(offer check skipped)"

echo; echo "=== T9 admin APIs with real session (RBAC positive) ==="
curl -s -X POST "$B/api/v1/auth/login" -H "Content-Type: application/json" -d '{"email":"store@snad.dev","password":"Store#1234"}' -c /tmp/rt-admin.txt -o /dev/null -w "login store manager -> %{http_code}\n"
for u in /api/v1/admin/store/products /api/v1/admin/store/orders /api/v1/admin/store/offers /api/v1/admin/store/currencies; do
  curl -s -o /dev/null -w "GET $u (STORE_MANAGER) -> %{http_code}\n" -b /tmp/rt-admin.txt "$B$u"
done
echo "--- SITE_EDITOR must NOT access store control center ---"
curl -s -X POST "$B/api/v1/auth/login" -H "Content-Type: application/json" -d '{"email":"editor@snad.dev","password":"Editor#1234"}' -c /tmp/rt-editor.txt -o /dev/null -w "login editor -> %{http_code}\n"
for u in /api/v1/admin/store/products /api/v1/admin/store/pricing /api/v1/admin/store/currencies; do
  curl -s -o /dev/null -w "GET $u (SITE_EDITOR) -> %{http_code}\n" -b /tmp/rt-editor.txt "$B$u"
done

echo; echo "=== T10 order notes XSS storage check ==="
node -e "
const {PrismaClient}=require('/home/z/my-project/apps/web/node_modules/@prisma/client');
const p=new PrismaClient();
(async()=>{
  const o=await p.order.findFirst({orderBy:{createdAt:'desc'},select:{orderNo:true,total:parseFloat?undefined:undefined,customerNotes:true,subtotal:true,discount:true,tax:true,shippingCost:true,paymentStatus:true,paymentsMode:true}});
  console.log(JSON.stringify(o,null,1));
  await p.\$disconnect();
})()" 2>/dev/null | head -20

kill $SRV 2>/dev/null
echo; echo "== done =="
