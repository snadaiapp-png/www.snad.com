import Link from 'next/link';

export default function DiscountsPage() {
  return (
    <div>
      <h1 className="text-xl font-black text-ink-900">قواعد الخصم (Discounts)</h1>
      <p className="tiny-note mt-1">نظرة موحدة على أدوات الخصم: العروض الزمنية (Offers) والكوبونات (Coupons). كل الخصومات تُدقق وتُعاد حسابها على الخادم — لا يثق النظام بأسعار أو خصومات المتصفح.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="card p-4">
          <p className="text-sm font-black">العروض (Percentage / Fixed / Bundle)</p>
          <p className="tiny-note mt-1">نطاقات: كل المنتجات، منتج محدد، تصنيف، مجموعة. نافذة زمنية حقيقية + حد استخدام. انتهاء النافذة يرفض الخصم تلقائيًا على الخادم.</p>
          <Link href="/admin/store/offers" className="link mt-2 inline-block">إدارة العروض ←</Link>
        </div>
        <div className="card p-4">
          <p className="text-sm font-black">الكوبونات (Coupon)</p>
          <p className="tiny-note mt-1">كود + نوع (نسبة/مبلغ) + حد أدنى للطلب + نافذة + حد استخدام. التحقق فقط على الخادم عند التطبيق وعند الإتمام.</p>
          <Link href="/admin/store/coupons" className="link mt-2 inline-block">إدارة الكوبونات ←</Link>
        </div>
        <div className="card p-4 sm:col-span-2">
          <p className="text-sm font-black">سعر العرض اليدوي (Offer price per product)</p>
          <p className="tiny-note mt-1">من صفحة المنتجات: حقل «سعر العرض» يضع سعرًا صريحًا أقل من الأساسي — يُطبق تلقائيًا في كل مكان (المتجر، السلة، الإتمام، عروض السعر) لأن السعر يُحل من الخادم دائمًا.</p>
          <Link href="/admin/store/products" className="link mt-2 inline-block">المنتجات والأسعار ←</Link>
        </div>
      </div>
    </div>
  );
}
