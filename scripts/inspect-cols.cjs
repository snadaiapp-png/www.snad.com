const { PrismaClient } = require('/home/z/my-project/apps/web/node_modules/@prisma/client');
const p = new PrismaClient();
(async () => {
  const cols = await p.$queryRawUnsafe(
    "SELECT table_name, column_name FROM information_schema.columns WHERE table_name IN ('Order','Quotation','QuoteRequest') ORDER BY table_name, ordinal_position"
  );
  console.log(JSON.stringify(cols));
  await p.$disconnect();
})().catch(e => console.log('ERR', e.message.slice(0, 150)));
