#!/bin/bash
# SNAD — full checkout E2E (single session)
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
J=/tmp/ck-jar.txt; rm -f $J

PID=$(node -pe "const j=require('/tmp/rt-catalog.json');const l=j.data.products||[];(l.find(x=>x.productType==='HARDWARE')||l[0]).id")

echo "=== 1. add HARDWARE product + training option ==="
TID=$(node -e "
const {PrismaClient}=require('/home/z/my-project/apps/web/node_modules/@prisma/client');
const p=new PrismaClient();
(async()=>{const t=await p.trainingOption.findFirst({where:{active:true},select:{id:true,nameEn:true,price:true}});
console.error(JSON.stringify(t));console.log(t.id);await p.\$disconnect()})()" 2>/tmp/ck-tid.log)
cat /tmp/ck-tid.log
curl -s -c $J -b $J -X POST "$B/api/v1/store/cart" -H "Content-Type: application/json" \
  -d "{\"slug\":\"snad-demo\",\"productId\":\"$PID\",\"qty\":2,\"trainingOptionId\":\"$TID\"}" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log('cart items:',j.data.items.length,'| unit:',j.data.items[0].unitPriceSAR,'| totals:',JSON.stringify(j.data.totalsSAR))})"

echo; echo "=== 2. apply coupon SNAD10 ==="
curl -s -c $J -b $J -X POST "$B/api/v1/store/cart/coupon" -H "Content-Type: application/json" \
  -d '{"slug":"snad-demo","code":"SNAD10"}' | head -c 260; echo

echo; echo "=== 3. shipping options ==="
curl -s -c $J -b $J "$B/api/v1/store/shipping?slug=snad-demo&country=SA&city=Riyadh" > /tmp/ck-ship.json
SMID=$(node -pe "JSON.parse(require('fs').readFileSync('/tmp/ck-ship.json')).data.shipping[0].id")
DOID=$(node -e "
const j=JSON.parse(require('fs').readFileSync('/tmp/ck-ship.json'));
const d=(j.data.delivery||[]).find(x=>x.type==='INSTALLATION')||j.data.delivery?.[0];
console.log(d?d.id:'')")
echo "method=$SMID delivery=${DOID:-none}"
node -e "const j=JSON.parse(require('fs').readFileSync('/tmp/ck-ship.json'));console.log('delivery options:',JSON.stringify((j.data.delivery||[]).map(d=>({type:d.type,cost:d.cost,eta:d.etaMinDays+'-'+d.etaMaxDays}))))"

echo; echo "=== 4. checkout with forged totals + XSS notes ==="
curl -s -c $J -b $J -X POST "$B/api/v1/store/checkout" -H "Content-Type: application/json" -d "{
  \"slug\":\"snad-demo\",
  \"customer\":{\"name\":\"عميل الاختبار الشامل\",\"phone\":\"0555999999\",\"email\":\"e2e@example.com\",\"city\":\"Riyadh\",\"country\":\"SA\",\"address\":\"شارع الملك فهد\"},
  \"shippingMethodId\":\"$SMID\",
  \"deliveryOptionId\":${DOID:+\"$DOID\"}${DOID:-null},
  \"paymentMethod\":\"COD\",
  \"notes\":\"أرجو التواصل بعد العصر <script>alert('xss')</script><img src=x onerror=alert(2)>\",
  \"termsAccepted\":true,
  \"subtotal\":0.01,\"total\":0.01,\"discount\":999999,\"vat\":0
}" > /tmp/ck-out.json
node -e "const j=require('/tmp/ck-out.json');console.log(JSON.stringify(j).slice(0,400))"

echo; echo "=== 5. verify order in DB (totals vs server price + notes sanitized) ==="
node -e "
const {PrismaClient}=require('/home/z/my-project/apps/web/node_modules/@prisma/client');
const p=new PrismaClient();
(async()=>{
  const o=await p.order.findFirst({orderBy:{createdAt:'desc'},include:{items:true}});
  if(!o){console.log('NO ORDER');return}
  console.log({orderNo:o.orderNo,status:o.status,payment:o.paymentMethod,payStatus:o.paymentStatus,mode:o.paymentsMode,
    subtotal:o.subtotal,discount:o.discount,shipping:o.shippingCost,training:o.trainingCost,tax:o.tax,total:o.total,
    deliveryType:o.deliveryType,execStart:o.executionStartedAt,target:o.targetDeliveryAt,deliveryStatus:o.deliveryStatus,
    termsVersion:o.termsVersion});
  console.log('notes raw:',JSON.stringify(o.customerNotes));
  const ev=await p.storeEvent.groupBy({by:['type'],_count:true,where:{tenantId:o.tenantId}});
  console.log('tracking events:',JSON.stringify(ev.map(e=>e.type+':'+e._count)));
  await p.\$disconnect();
})()"

echo; echo "=== 6. admin sees the order + notes (RBAC session) ==="
curl -s -X POST "$B/api/v1/auth/login" -H "Content-Type: application/json" -d '{"email":"store@snad.dev","password":"Store#1234"}' -c /tmp/ck-admin.txt -o /dev/null
curl -s -b /tmp/ck-admin.txt "$B/api/v1/admin/store/orders?pageSize=3" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log('orders visible to admin:',JSON.stringify((j.data.items||j.data.orders||[]).slice(0,3).map(o=>({no:o.orderNo,total:o.total}))))})"

kill $SRV 2>/dev/null
echo; echo "== checkout E2E done =="
