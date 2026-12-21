#!/bin/bash
# SNAD — checkout E2E round 2 (node-built payload)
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
J=/tmp/ck2-jar.txt; rm -f $J

PID=$(node -pe "const j=require('/tmp/rt-catalog.json');const l=j.data.products||[];(l.find(x=>x.productType==='HARDWARE')||l[0]).id")
curl -s -c $J -b $J -X POST "$B/api/v1/store/cart" -H "Content-Type: application/json" -d "{\"slug\":\"snad-demo\",\"productId\":\"$PID\",\"qty\":2}" -o /dev/null
curl -s -c $J -b $J -X POST "$B/api/v1/store/cart/coupon" -H "Content-Type: application/json" -d '{"slug":"snad-demo","code":"SNAD10"}' -o /dev/null
curl -s -c $J -b $J "$B/api/v1/store/shipping?slug=snad-demo&country=SA&city=Riyadh" > /tmp/ck2-ship.json
SMID=$(node -pe "JSON.parse(require('fs').readFileSync('/tmp/ck2-ship.json')).data.shipping[0].methodId")
DOID=$(node -pe "const j=JSON.parse(require('fs').readFileSync('/tmp/ck2-ship.json'));const d=(j.data.delivery||[]).find(x=>x.type==='INSTALLATION');d?d.id:''")

node -e "
const fs=require('fs');
const smid=process.argv[1], doid=process.argv[2];
const body={slug:'snad-demo',
 customer:{name:'عميل الاختبار الشامل',phone:'0555999999',email:'e2e@example.com',city:'Riyadh',country:'SA',address:'شارع الملك فهد'},
 shippingMethodId:smid, deliveryOptionId:doid||null, paymentMethod:'BANK_TRANSFER',
 notes:'أرجو التواصل بعد العصر <script>alert(1)</script><img src=x onerror=alert(2)>',
 termsAccepted:true,
 subtotal:0.01,total:0.01,discount:999999,vat:0};
fs.writeFileSync('/tmp/ck2-body.json',JSON.stringify(body));
" "$SMID" "$DOID"

echo "=== checkout (forged totals + XSS notes) ==="
curl -s -c $J -b $J -X POST "$B/api/v1/store/checkout" -H "Content-Type: application/json" --data @/tmp/ck2-body.json | head -c 300; echo

echo; echo "=== order verification ==="
export VDB="file:/tmp/localrun/data/snad.db"
DATABASE_URL=$VDB node -e "
const {PrismaClient}=require('/home/z/my-project/apps/web/node_modules/@prisma/client');
const p=new PrismaClient();
(async()=>{
  const o=await p.order.findFirst({orderBy:{createdAt:'desc'}});
  if(!o||o.orderNo==='SO-1050'){console.log('CHECKOUT DID NOT CREATE ORDER');return}
  const expectedSubtotal=5865, expectedDiscount=586.5;
  console.log({orderNo:o.orderNo,pay:o.paymentMethod,payStatus:o.paymentStatus,mode:o.paymentsMode,
    subtotal:o.subtotal,discount:o.discount,shipping:o.shippingCost,training:o.trainingCost,tax:o.tax,total:o.total,
    deliveryType:o.deliveryType,termsVersion:o.termsVersion,termsAt:!!o.termsAcceptedAt});
  console.log('totals match server math:', Math.abs(o.subtotal-expectedSubtotal)<0.01 && Math.abs(o.discount-expectedDiscount)<0.01);
  console.log('notes stored:',JSON.stringify(o.customerNotes));
  console.log('notes XSS neutralized:', !/[<>]|onerror|script/i.test(o.customerNotes||''));
  await p.\$disconnect();
})()"

echo; echo "=== delivery timer: admin starts execution (§16) ==="
curl -s -X POST "$B/api/v1/auth/login" -H "Content-Type: application/json" -d '{"email":"store@snad.dev","password":"Store#1234"}' -c /tmp/ck2-admin.txt -o /dev/null
export VDB="file:/tmp/localrun/data/snad.db"
ORD=$(DATABASE_URL=$VDB node -e "
const {PrismaClient}=require('/home/z/my-project/apps/web/node_modules/@prisma/client');
const p=new PrismaClient();
(async()=>{const o=await p.order.findFirst({orderBy:{createdAt:'desc'},select:{id:true,orderNo:true}});console.log(o.orderNo+'|'+o.id);await p.\$disconnect()})()")
ORDID=${ORD#*|}; echo "order: ${ORD%%|*}"
curl -s -b /tmp/ck2-admin.txt -X PATCH "$B/api/v1/admin/store/orders" -H "Content-Type: application/json" -d '{"id":"'"$ORDID"'","action":"start_execution","promisedHours":24}' | head -c 200; echo
DATABASE_URL=$VDB node -e "
const {PrismaClient}=require('/home/z/my-project/apps/web/node_modules/@prisma/client');
const p=new PrismaClient();
(async()=>{
  const o=await p.order.findFirst({orderBy:{createdAt:'desc'},select:{orderNo:true,executionStartedAt:true,promisedDurationHours:true,targetDeliveryAt:true,deliveryStatus:true,customerNotes:true,termsVersion:true}});
  console.log('timer:',JSON.stringify(o,null,1));
  const a=await p.auditLog.findFirst({orderBy:{createdAt:'desc'},select:{action:true,userId:true,entity:true,meta:true}});
  console.log('audit:',JSON.stringify(a).slice(0,300));
  await p.\$disconnect();
})()"

kill $SRV 2>/dev/null
echo; echo "== done =="
