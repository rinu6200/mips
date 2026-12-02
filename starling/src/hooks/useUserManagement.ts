import { useState, useCallback } from 'react';
import { useMsal } from '@azure/msal-react';
import { API_ENDPOINTS } from '@/config/api';
import { http } from '@/lib/http';

export interface OnboardResult {
  created: boolean;
  message?: string;
  user?: any;
  invited?: any;
  groups?: {
    added: string[];
    failed: Array<{ groupId: string; error: any }>;
    alreadyMember?: string[];
    all?: string[];  // Full list of user's group IDs for caching
  };
}

export interface UseUserManagementReturn {
  isLoading: boolean;
  error: string | null;
  lastResult: OnboardResult | null;
  onboardUser: (idToken?: string, user?: any) => Promise<OnboardResult>;
  clearError: () => void;
}

export function useUserManagement(): UseUserManagementReturn {
  const { instance, accounts } = useMsal();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<OnboardResult | null>(null);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const onboardUser = useCallback(async (idToken?: string, user?: any): Promise<OnboardResult> => {
    setIsLoading(true);
    setError(null);

    try {
      let tokenToUse = idToken;
      if (!tokenToUse && accounts.length > 0) {
        const tokenRequest = {
          scopes: ['User.Read'],
          account: accounts[0],
        };
        const tokenResponse = await instance.acquireTokenSilent(tokenRequest);
        tokenToUse = tokenResponse.idToken;
      }

      const response = await http.post(API_ENDPOINTS.ONBOARD, {
        idToken: tokenToUse,
        user: user,
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Onboarding failed');
      }

      setLastResult(result);
      return result;

    } catch (err: any) {
      const errorMessage = err.message || 'Unknown error occurred';
      setError(errorMessage);
      
      const failureResult: OnboardResult = {
        created: false,
        message: errorMessage
      };
      
      setLastResult(failureResult);
      return failureResult;
    } finally {
      setIsLoading(false);
    }
  }, [instance, accounts]);

  return {
    isLoading,
    error,
    lastResult,
    onboardUser,
    clearError
  };
}