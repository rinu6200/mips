'use client'

// This is the client component that contains your interactive CustomerPortal
import CustomerPortal from '../../components/CustomerPortal';

interface CustomerPortalClientProps {
  session: {
    authenticated: boolean;
    email: string;
    groups: string[];
    displayName?: string;
  };
}

export default function CustomerPortalClient({ session }: CustomerPortalClientProps) {
  // Session is already verified on server
  // This component only renders for authenticated users
  
  return <CustomerPortal session={session} />;
}
