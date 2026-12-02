import { useState, useCallback } from 'react';
import { useMsal } from '@azure/msal-react';
import { API_ENDPOINTS } from '@/config/api';
import { http } from '@/lib/http';

interface AccessCheckResult {
  hasAccess: boolean;
  user?: {
    mail: string;
    displayName: string;
  };
  groups?: Array<{
    id: string;
    displayName: string;
  }>;
}

export function useRbac() {
  const { instance, accounts } = useMsal();
  const [isChecking, setIsChecking] = useState(false);

  const checkAccess = useCallback(async (groupName: string): Promise<AccessCheckResult> => {
    setIsChecking(true);

    try {
      const account = accounts[0];
      if (!account) {
        throw new Error('No authenticated user found');
      }

      console.log('🔍 RBAC Check Starting...');
      console.log('User:', account.username);
      console.log('Required Group ID:', groupName);

      const response = await instance.acquireTokenSilent({
        scopes: ['User.Read'],
        account
      });

      console.log('✓ Token acquired');

      const requestBody = {
        idToken: response.idToken,
        groupName
      };

      console.log('📤 Sending access check request to:', API_ENDPOINTS.CHECK_ACCESS);
      console.log('Request body:', { ...requestBody, idToken: '[REDACTED]' });

      const accessResponse = await http.post(API_ENDPOINTS.CHECK_ACCESS, requestBody);

      console.log('📥 Response status:', accessResponse.status);

      const result = await accessResponse.json();
      console.log('📥 Response body:', result);

      if (!accessResponse.ok) {
        console.error('❌ Access check failed:', result);
        throw new Error(result.error || result.detail || 'Access check failed');
      }

      console.log('✓ Access check result:', result.hasAccess ? '✓ GRANTED' : '✗ DENIED');
      if (result.groups) {
        console.log('User groups:', result.groups.map((g: any) => `${g.displayName} (${g.id})`));
      }

      return result;

    } catch (error: any) {
      console.error('❌ Access check error:', error);
      console.error('Error details:', {
        message: error.message,
        stack: error.stack
      });
      return {
        hasAccess: false
      };
    } finally {
      setIsChecking(false);
    }
  }, [instance, accounts]);

  return {
    checkAccess,
    isChecking
  };
}