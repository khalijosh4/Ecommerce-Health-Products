import { Link } from 'react-router-dom';
import { useCounties } from '../components/AddressForm';
import { EmptyState } from '../components/ui';
import { formatKES, useDocumentTitle } from '../lib/format';

export function DeliveryInfo() {
  useDocumentTitle('Delivery & returns');
  const counties = useCounties();
  return (
    <div className="container section narrow">
      <h1 className="page-title">Delivery & returns</h1>
      <section className="card prose">
        <h2>Where we deliver</h2>
        <p>We deliver to all 47 counties in Kenya. The delivery fee and estimated delivery time for your county are shown at checkout before you pay.</p>
        <h2>Payment</h2>
        <p>Pay instantly with M-Pesa (you’ll receive a prompt on your phone) or choose cash on delivery and pay when your order arrives.</p>
        <h2>Tracking your order</h2>
        <p>
          Follow every step from <Link to="/account/orders">My orders</Link>. You can print a receipt for any order from its order page.
        </p>
        <h2>Returns</h2>
        <p>For hygiene and safety reasons, opened health and personal-care products cannot be returned unless they arrived damaged or incorrect. Contact us within 48 hours of delivery with your order number.</p>
      </section>
      {counties.length > 0 && (
        <section className="card">
          <h2>Delivery fees by county</h2>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>County</th>
                  <th className="num">Fee</th>
                  <th className="num">Estimated time</th>
                </tr>
              </thead>
              <tbody>
                {counties.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td className="num">{formatKES(c.deliveryFee)}</td>
                    <td className="num">
                      {c.estDaysMin}–{c.estDaysMax} days
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

export function NotFound() {
  useDocumentTitle('Page not found');
  return (
    <div className="container section">
      <EmptyState
        title="Page not found"
        text="The page you’re looking for doesn’t exist or has moved."
        action={
          <Link to="/" className="btn btn-primary">
            Back to home
          </Link>
        }
      />
    </div>
  );
}
