import OrderStatusView from '@/components/modules/commerce/order-status-view';

export const metadata = { title: 'Order Status | SNAD Store' };

export default async function OrderResultPage({ params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = await params;
  return <OrderStatusView orderNo={orderNo} />;
}
