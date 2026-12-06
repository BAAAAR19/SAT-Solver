import { Link } from 'react-router-dom';

import { Card } from '../components/ui/Card';

// Keep the missing-route page simple and easy to recover from.
export function NotFoundPage() {
  return (
    <div className="page">
      <Card
        title="Page not found"
        description="The route you requested does not exist in this frontend."
        padding="lg"
      >
        <Link to="/" className="text-link">
          Return to the overview page
        </Link>
      </Card>
    </div>
  );
}
