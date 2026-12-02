/* eslint-disable react/no-unescaped-entities */
'use client'


import { http } from '@/lib/http';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useMsal } from '@azure/msal-react';
import { loginRequest } from '../authConfig';
import { useUserManagement } from '../hooks/useUserManagement';
import { LogIn, LogOut, Sliders, ArrowLeft, User, TrendingUp, ArrowRight, Brain, CheckCircle, Cpu, BarChart3, Copy, Server, ChevronDown, ChevronUp, Shield } from 'lucide-react';
import Link from 'next/link';
import { logoutPortal } from '@/utils/auth/logoutPortal';

interface CustomerPortalProps {
  session?: {
    authenticated: boolean;
    email: string;
    groups: string[];
    displayName?: string;
  };
}

export default function CustomerPortal({ session }: CustomerPortalProps) {
  const router = useRouter();
  const { instance, accounts } = useMsal();
  const { onboardUser, isLoading, error: hookError } = useUserManagement();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [showNotification, setShowNotification] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState('');
  const onboardingAttempted = useRef(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [isNewUser, setIsNewUser] = useState<boolean | null>(null);

  // ECR Credentials state
  const [ecrLoading, setEcrLoading] = useState(false);
  const [ecrCredentials, setEcrCredentials] = useState<any>(null);
  const [ecrError, setEcrError] = useState<string | null>(null);
  const [ecrSuccess, setEcrSuccess] = useState<string | null>(null);
  const [copySuccess, setCopySuccess] = useState<string | null>(null);
  const [ecrExpanded, setEcrExpanded] = useState(true);
  const [isAdminUser, setIsAdminUser] = useState(false);

  // Check if the current user has any admin access (super_admin or group_admin via JSON)
  const checkAdminAccess = async () => {
    try {
      const response = await http.post('/api/admin/context', {});
      if (response.ok) {
        setIsAdminUser(true);
      }
    } catch {
      // Not an admin - silently ignore
    }
  };

  // Fetch fresh session from backend
  const fetchFreshSession = async () => {
    try {
      const response = await http.get('/api/auth/session');

      if (response.ok) {
        const sessionData = await response.json();
        console.log('🔄 Refreshed session data:', sessionData);

        // Update user state with fresh data
        const displayName = sessionData.displayName || sessionData.email?.split('@')[0] || 'User';
        setUser({
          name: displayName,
          email: sessionData.email,
          avatar: displayName.charAt(0).toUpperCase()
        });
      }
    } catch (error) {
      console.error('Failed to refresh session:', error);
    }
  };

  // Initialize user from session (works for both Google and Microsoft)
  useEffect(() => {
    console.log('🔍 CustomerPortal session data:', session);
    if (session?.authenticated && session?.email) {
      setIsLoggedIn(true);
      // Fallback: if displayName is undefined/null, try to get a nicer name from email
      let displayName = session.displayName;
      if (!displayName || displayName === 'undefined') {
        // Extract name from email (e.g., "sgandhi@mips.com" → "sgandhi")
        displayName = session.email.split('@')[0];
        console.log('⚠️ No displayName in session, using email prefix:', displayName);
      }
      console.log('Using displayName:', displayName);
      setUser({
        name: displayName,
        email: session.email,
        avatar: displayName.charAt(0).toUpperCase()
      });

      // Fetch fresh session to ensure we have the latest displayName
      // This is especially important for Google users who don't go through onboarding
      fetchFreshSession();
      checkAdminAccess();
    } else if (accounts.length > 0) {
      // Fallback to MSAL for backward compatibility
      setIsLoggedIn(true);
      const account = accounts[0];
      const displayName = account.name || account.username.split('@')[0];
      setUser({
        name: displayName,
        email: account.username,
        avatar: displayName.charAt(0).toUpperCase()
      });
    } else {
      // No session and no MSAL account - this shouldn't happen
      // The server should have redirected to /login
      console.error('CustomerPortal rendered without authentication!');
      router.push('/login');
    }
  }, [session, accounts, router]);


  const handleOnboarding = useCallback(async () => {
    /* istanbul ignore next -- defensive check against concurrent onboarding */
    if (onboardingAttempted.current || isLoading) {
      return;
    }

    try {
      onboardingAttempted.current = true;
      setLoadingStep(0);

      // Faster animation - 300ms per step instead of 600ms
      const stepInterval = setInterval(() => {
        setLoadingStep(prev => Math.min(prev + 1, 3));
      }, 300);

      const result = await onboardUser();

      clearInterval(stepInterval);
      setLoadingStep(4); // Complete
      setIsNewUser(result.created);


      if (result.created === true) {
        setNotificationMessage(`Welcome! Your account has been created and you've been added to the appropriate groups.`);
        setShowNotification(true);
        setTimeout(() => setShowNotification(false), 5000);
      } else if (result.created === false) {
        setNotificationMessage(result.message || 'Welcome back! Your group memberships have been verified.');
        setShowNotification(true);
        setTimeout(() => setShowNotification(false), 5000);
      }

      // Fetch fresh session to get updated displayName and groups
      fetchFreshSession();

    } catch (error) {
      console.error('Onboarding error:', error);
      setNotificationMessage(`Error: ${hookError || 'Unknown error occurred'}`);
      setShowNotification(true);
      setTimeout(() => setShowNotification(false), 5000);

      onboardingAttempted.current = false;
      setLoadingStep(0);
      setIsNewUser(null);
    }
  }, [onboardUser, isLoading, hookError, accounts]);


  useEffect(() => {
    // Only run onboarding for Microsoft users (those with MSAL accounts)
    // Google users skip Entra ID onboarding - they're kept separate
    const isMicrosoftUser = accounts.length > 0;

    if (isLoggedIn && user && isMicrosoftUser && !onboardingAttempted.current && !isLoading) {
      const sessionKey = `onboarded_${user.email}`;
      const alreadyOnboarded = localStorage.getItem(sessionKey);

      if (!alreadyOnboarded) {
        handleOnboarding().then(() => {
          localStorage.setItem(sessionKey, 'true');
        });
      }
    } else if (isLoggedIn && user && !isMicrosoftUser) {
      // Google user - skip onboarding, just log
      console.log('Google user authenticated - skipping Entra ID onboarding');
    }
  }, [isLoggedIn, user, accounts, isLoading, handleOnboarding]);

  /* Dead/unused handleLogin commented out for coverage:
  const handleLogin = async () => {
    // Redirect to login page (supports both Google and Microsoft)
    router.push('/login');
  };
  */

  const handleLogout = async () => {
    try {
      const result = await logoutPortal({
        instance,
        accounts,
        email: user?.email || accounts[0]?.username,
      });
      if (result === 'redirecting') {
        return;
      }

      // Only show Google logout if the user is a Google user (no MSAL accounts)
      if (accounts.length === 0 && user && user.email && user.email.includes('@gmail.com')) {
        const googleLogoutUrl = 'https://accounts.google.com/Logout';
        window.open(googleLogoutUrl, '_blank');
      }

      // GitHub logout (clear cookies, not a true OAuth logout)
      document.cookie = 'user_session=; Max-Age=0; path=/;';
      document.cookie = 'session_token=; Max-Age=0; path=/;';

      // Clear local state
      setIsLoggedIn(false);
      setUser(null);
      localStorage.clear();

      // Always force redirect to login page
      /* istanbul ignore next -- JSDOM does not implement window.location.href navigation */
      window.location.href = '/login';
    } catch (error) {
      console.error('Logout error:', error);
      window.alert('Logout could not be completed. Please try again.');
    }
  };

  /**

  * Check if user is in MIPS group using cached group data (no fallback)
    */
  /* Dead/unused isMipsUser commented out for coverage:
  const isMipsUser = () => {
    const MIPS_GROUP_ID =
      process.env.NEXT_PUBLIC_MIPS_USER_GROUP_ID ||
      "76422c61-ee06-4fbe-a58d-6ac31f1d58a8";

    const EXTERNAL_MIPS_GROUP_ID =
      process.env.NEXT_PUBLIC_EXTERNAL_MIPS_GROUP_ID ||
      "6193cb45-a090-4874-9249-c6704b364a55";

    const ALLOWED_MIPS_GROUPS = [MIPS_GROUP_ID, EXTERNAL_MIPS_GROUP_ID];

    console.log('🔍 Checking MIPS user access:');
    console.log('Allowed groups:', ALLOWED_MIPS_GROUPS);

    // First, check session groups (works for both Google and Microsoft)
    if (session?.groups && Array.isArray(session.groups)) {
      console.log('Session groups:', session.groups);
      const hasAccess = session.groups.some(group => ALLOWED_MIPS_GROUPS.includes(group));
      console.log('Has MIPS access from session:', hasAccess);
      return hasAccess;
    }

    // Fallback: Check MSAL accounts (backward compatibility)
    if (accounts.length === 0) {
      console.log('No session groups and no MSAL accounts');
      return false;
    }

    const userEmail = accounts[0].username;
    const cachedGroupsKey = `user_groups_${userEmail}`;
    const cachedGroupsStr = localStorage.getItem(cachedGroupsKey);

    // No fallback — strictly group-based
    if (!cachedGroupsStr) {
      console.log('No cached groups for MSAL user');
      return false;
    }

    try {
      const userGroupIds = JSON.parse(cachedGroupsStr);
      console.log('Cached groups:', userGroupIds);
      const hasAccess = userGroupIds.some((group: string) => ALLOWED_MIPS_GROUPS.includes(group));
      console.log('Has MIPS access from cache:', hasAccess);
      return hasAccess;
    } catch (e) {
      console.error("Error parsing cached groups:", e);
      return false;
    }
  };
  */


  /**
   * Fetches ECR credentials from AWS Lambda via API Gateway
   */
  const getECRCredentials = async () => {
    if (!accounts[0]) {
      setEcrError('Please login to fetch ECR credentials.');
      return;
    }

    setEcrLoading(true);
    setEcrError(null);
    setEcrSuccess(null);
    setEcrCredentials(null);

    try {
      // Get access token from MSAL (Azure AD)
      const response = await instance.acquireTokenSilent({
        ...loginRequest,
        account: accounts[0]
      });

      const token = response.accessToken;
      const apiUrl = process.env.NEXT_PUBLIC_ECR_API_URL;

      if (!apiUrl) {
        throw new Error('ECR API URL not configured');
      }

      // Call AWS API Gateway
      const apiResponse = await fetch(apiUrl, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });

      if (!apiResponse.ok) {
        const errorData = await apiResponse.json().catch(() => ({
          error: 'Failed to fetch credentials'
        }));
        throw new Error(errorData.error || errorData.message || `API returned ${apiResponse.status}`);
      }

      const data = await apiResponse.json();
      setEcrCredentials(data);
      setEcrSuccess('✅ ECR credentials retrieved successfully!');
      setTimeout(() => setEcrSuccess(null), 5000);

    } catch (error: any) {
      console.error('Error fetching ECR credentials:', error);
      setEcrError(`Failed to get ECR credentials: ${error.message}`);
    } finally {
      setEcrLoading(false);
    }
  };

  /**
   * Copies text to clipboard
   */
  const copyToClipboard = async (text: string, fieldName: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopySuccess(`✓ ${fieldName} copied!`);
      setTimeout(() => setCopySuccess(null), 2000);
    } catch (error) {
      setEcrError('Failed to copy to clipboard');
    }
  };

  /**
   * Calculates time remaining until credentials expire
   */
  const getTimeRemaining = (expiryDate: string) => {
    const now = new Date();
    const expiry = new Date(expiryDate);
    const diff = expiry.getTime() - now.getTime();

    if (diff < 0) return 'Expired';

    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

    return `${hours}h ${minutes}m remaining`;
  };

  /**
   * Generates complete Docker login command
   */
  const getDockerCommand = () => {
    if (!ecrCredentials) return '';
    return `echo "${ecrCredentials.password}" | docker login --username ${ecrCredentials.username} --password-stdin ${ecrCredentials.registry}`;
  };

  // If not logged in, this component shouldn't even render
  // The server should have redirected to /login
  if (!isLoggedIn) {
    return null; // Return nothing, let server-side redirect handle it
  }

  // Show portal content for authenticated users
  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-purple-50">
      {/* Loading Overlay - Full Screen During Onboarding */}
      {isLoading && (
        <div className="fixed inset-0 bg-gradient-to-br from-blue-50 via-white to-purple-50 z-50 flex items-center justify-center">
          <div className="bg-card rounded-2xl shadow-2xl p-8 max-w-md mx-4">
            <div className="flex flex-col items-center">
              {/* Animated Spinner */}
              <div className="relative w-20 h-20 mb-6">
                <div className="absolute inset-0 border-4 border-blue-200 rounded-full"></div>
                <div className="absolute inset-0 border-4 border-blue-600 rounded-full border-t-transparent animate-spin"></div>
              </div>

              {/* Loading Text */}
              <h3 className="text-2xl font-bold text-neutral-900 mb-2">
                {loadingStep === 0 ? 'Verifying your account' :
                  loadingStep === 1 ? (isNewUser === false ? 'Checking your profile' : 'Setting up your account') :
                    loadingStep === 2 ? 'Configuring access' :
                      loadingStep === 3 ? 'Finalizing permissions' : 'Almost ready...'}
              </h3>
              <p className="text-neutral-600 text-center">
                {loadingStep === 0 ? 'Authenticating with Azure AD...' :
                  loadingStep === 1 ? 'Retrieving user information...' :
                    loadingStep === 2 ? 'Assigning security groups...' :
                      loadingStep === 3 ? 'Setting up your workspace...' : 'Completing setup...'}
              </p>

              {/* Progress Steps */}
              <div className="flex items-center space-x-2 mt-6">
                {[0, 1, 2, 3].map((step) => (
                  <div
                    key={step}
                    className={`w-3 h-3 rounded-full transition-all duration-300 ${loadingStep > step ? 'bg-blue-600 scale-110' :
                      loadingStep === step ? 'bg-blue-400 animate-pulse' :
                        'bg-neutral-300'
                      }`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Notification */}
      {showNotification && (
        <div className="fixed top-4 right-4 z-50 bg-green-600 text-white px-6 py-3 rounded-lg shadow-lg animate-fade-in">
          {notificationMessage}
        </div>
      )}

      {/* Header */}
      <header className="bg-card shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <Link
              href="/"
              className="flex items-center space-x-2 text-neutral-700 hover:text-blue-600 transition-colors"
            >
              <ArrowLeft size={20} />
              <span className="font-semibold">Back to MIPS Home</span>
            </Link>

            {/* User Profile */}
            <div className="flex items-center space-x-4">
              <div className="text-right hidden sm:block">
                <p className="text-sm font-medium text-neutral-900">{user?.name}</p>
                <p className="text-xs text-neutral-500">{user?.email}</p>
              </div>
              <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-purple-600 rounded-full flex items-center justify-center text-white font-bold">
                {user?.avatar}
              </div>
              {/* Admin Button - Visible to super admins and group admins (includes JSON-assigned group admins) */}
              {isAdminUser && (
                <Link
                  href="/admin"
                  className="flex items-center space-x-2 text-neutral-700 hover:text-blue-600 transition-colors"
                  title="Admin Panel"
                >
                  <Shield size={20} />
                  <span className="hidden sm:inline font-medium">Admin</span>
                </Link>
              )}
              <button
                onClick={handleLogout}
                className="flex items-center space-x-2 text-neutral-700 hover:text-red-600 transition-colors"
              >
                <LogOut size={20} />
                <span className="hidden sm:inline font-medium">Logout</span>
              </button>
            </div>
          </div>
        </div>
      </header>
      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Welcome Section - More Compact */}
        <div className="bg-gradient-to-br from-blue-600 to-purple-700 rounded-xl shadow-xl p-6 mb-6 text-white">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold mb-2">
                Welcome back, {user?.name?.split(' ')[0]}!
              </h1>
              <p className="text-blue-100 text-sm sm:text-base">
                Access MIPS development tools and resources
              </p>
            </div>
            <div className="hidden sm:block">
              <div className="w-16 h-16 bg-card/20 backdrop-blur-sm rounded-xl flex items-center justify-center">
                <Cpu className="text-white" size={32} />
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-6">
          {/* Nova Chat Section - Standalone */}
          <div className="bg-gradient-to-br from-purple-50 to-white rounded-xl shadow-lg p-6 border-2 border-purple-200">
            <div className="flex items-center justify-between">
              <div className="flex items-center">
                <div className="w-12 h-12 bg-gradient-to-br from-purple-500 to-purple-700 rounded-lg flex items-center justify-center mr-3">
                  <Brain className="text-white" size={24} />
                </div>
                <div>
                  <h2 className="text-2xl font-bold text-neutral-900">Nova Chat</h2>
                  <p className="text-purple-700 text-sm font-medium">AI-Powered Assistant</p>
                </div>
              </div>

              <a
                href="https://nova.mips.com/chat/oauth/openid"
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:inline-flex items-center space-x-2 bg-gradient-to-r from-purple-600 to-purple-700 hover:from-purple-700 hover:to-purple-800 text-white px-6 py-3 rounded-lg font-semibold transition-all hover:scale-105 shadow-md group"
              >
                <span>Open Nova Chat</span>
                <ArrowRight className="group-hover:translate-x-1 transition-transform" size={18} />
              </a>
            </div>

            {/* Mobile Button */}
            <a
              href="https://nova.mips.com/chat/oauth/openid"
              target="_blank"
              rel="noopener noreferrer"
              className="sm:hidden flex items-center justify-center space-x-2 bg-gradient-to-r from-purple-600 to-purple-700 hover:from-purple-700 hover:to-purple-800 text-white px-6 py-3 rounded-lg font-semibold transition-all mt-4 shadow-md group"
            >
              <span>Open Nova Chat</span>
              <ArrowRight className="group-hover:translate-x-1 transition-transform" size={18} />
            </a>
          </div>

          {/* Develop & Deploy Section - Tighter Layout */}
          <div className="bg-card rounded-xl shadow-lg p-6 border border-blue-100">
            <div className="flex items-center mb-4">
              <div className="w-12 h-12 bg-gradient-to-br from-blue-500 to-blue-700 rounded-lg flex items-center justify-center mr-3">
                <Sliders className="text-white" size={24} />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-neutral-900">Develop & Deploy</h2>
                <p className="text-blue-700 text-sm font-medium">Configuration & Design Tools</p>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              {/* I8500 Configurator - Only for MIPS users */}
              <button
                onClick={() => router.push('/configurator/I8500')}
                className="bg-gradient-to-br from-blue-50 to-white rounded-lg p-4 shadow-sm hover:shadow-md transition-all border-2 border-transparent hover:border-blue-400 group text-left"
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
                    <Cpu className="text-blue-600" size={20} />
                  </div>
                  <ArrowRight className="text-neutral-400 group-hover:text-blue-600 group-hover:translate-x-1 transition-all" size={18} />
                </div>
                <h3 className="text-lg font-bold text-neutral-900 group-hover:text-blue-600 transition-colors mb-1">
                  I8500 Configurator
                </h3>
                <p className="text-neutral-600 text-sm leading-snug">
                  Configure and customize I8500 processor designs
                </p>
              </button>

              {/* M8500 Configurator - Only for MIPS users */}
              <button
                onClick={() => router.push('/configurator/M8500')}
                className="bg-gradient-to-br from-blue-50 to-white rounded-lg p-4 shadow-sm hover:shadow-md transition-all border-2 border-transparent hover:border-blue-400 group text-left"
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
                    <Cpu className="text-blue-600" size={20} />
                  </div>
                  <ArrowRight className="text-neutral-400 group-hover:text-blue-600 group-hover:translate-x-1 transition-all" size={18} />
                </div>
                <h3 className="text-lg font-bold text-neutral-900 group-hover:text-blue-600 transition-colors mb-1">
                  M8500 Configurator
                </h3>
                <p className="text-neutral-600 text-sm leading-snug">
                  Configure and customize M8500 processor designs
                </p>
              </button>

              {/* RavenDrive Configurator - Only for MIPS users */}
              <button
                onClick={() => router.push('/configurator/ravenDrive')}
                className="bg-gradient-to-br from-blue-50 to-white rounded-lg p-4 shadow-sm hover:shadow-md transition-all border-2 border-transparent hover:border-blue-400 group text-left"
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
                    <Cpu className="text-blue-600" size={20} />
                  </div>
                  <ArrowRight className="text-neutral-400 group-hover:text-blue-600 group-hover:translate-x-1 transition-all" size={18} />
                </div>
                <h3 className="text-lg font-bold text-neutral-900 group-hover:text-blue-600 transition-colors mb-1">
                  RavenDrive Configurator
                </h3>
                <p className="text-neutral-600 text-sm leading-snug">
                  Configure and customize RavenDrive SoC designs
                </p>
              </button>

              {/* Atlas Explorer */}
              <a
                href="https://mips.com/products/software/mips-atlas-explorer/"
                target="_blank"
                rel="noopener noreferrer"
                className="bg-gradient-to-br from-indigo-50 to-white rounded-lg p-4 shadow-sm hover:shadow-md transition-all border-2 border-transparent hover:border-indigo-400 group text-left"
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="w-10 h-10 bg-indigo-100 rounded-lg flex items-center justify-center">
                    <svg className="w-5 h-5 text-indigo-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
                    </svg>
                  </div>
                  <ArrowRight className="text-neutral-400 group-hover:text-indigo-600 group-hover:translate-x-1 transition-all" size={18} />
                </div>
                <h3 className="text-lg font-bold text-neutral-900 group-hover:text-indigo-600 transition-colors mb-1">
                  Atlas Explorer
                </h3>
                <p className="text-neutral-600 text-sm leading-snug">
                  VS Code plugin for development and optimization
                </p>
              </a>
            </div>
          </div>
          {/* PPA Explorer Section - Tighter Layout */}
          {/* PPA Explorer Section - Tighter Layout */}
          <div className="bg-card rounded-xl shadow-lg p-6 border border-green-100">
            <div className="flex items-center mb-4">
              <div className="w-12 h-12 bg-gradient-to-br from-green-500 to-emerald-600 rounded-lg flex items-center justify-center mr-3">
                <TrendingUp className="text-white" size={24} />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-neutral-900">PPA Explorer</h2>
                <p className="text-green-700 text-sm font-medium">Power, Performance & Area Analysis</p>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* IPDB Viewer */}
              <a
                href="http://mipsweb.mipstec.com/mips/test/ipdb/ipdb-web/index.html"
                target="_blank"
                rel="noopener noreferrer"
                className="bg-gradient-to-br from-green-50 to-white rounded-lg p-4 shadow-sm hover:shadow-md transition-all border-2 border-transparent hover:border-green-400 group text-left"
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="w-10 h-10 bg-green-100 rounded-lg flex items-center justify-center">
                    <svg className="w-5 h-5 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4" />
                    </svg>
                  </div>
                  <ArrowRight className="text-neutral-400 group-hover:text-green-600 group-hover:translate-x-1 transition-all" size={16} />
                </div>
                <h3 className="text-base font-bold text-neutral-900 group-hover:text-green-600 transition-colors mb-1">
                  IPDB Viewer
                </h3>
                <p className="text-neutral-600 text-xs leading-snug">
                  Golden reference for PPA data of all IP/SoC configs
                </p>
              </a>

              {/* Tech Node Translator */}
              <a
                href="http://mipsweb.mipstec.com/mips/test/ipdb/Tech_Node/index.html"
                target="_blank"
                rel="noopener noreferrer"
                className="bg-gradient-to-br from-emerald-50 to-white rounded-lg p-4 shadow-sm hover:shadow-md transition-all border-2 border-transparent hover:border-emerald-400 group text-left"
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="w-10 h-10 bg-emerald-100 rounded-lg flex items-center justify-center">
                    <svg className="w-5 h-5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                    </svg>
                  </div>
                  <ArrowRight className="text-neutral-400 group-hover:text-emerald-600 group-hover:translate-x-1 transition-all" size={16} />
                </div>
                <h3 className="text-base font-bold text-neutral-900 group-hover:text-emerald-600 transition-colors mb-1">
                  Tech Node Translator
                </h3>
                <p className="text-neutral-600 text-xs leading-snug">
                  Convert PPA data from one tech node to another
                </p>
              </a>

              {/* SoC PPA Calculator */}
              <a
                href="http://mipsweb.mipstec.com/mips/test/ipdb/soc-ppa-calculator/index.html"
                target="_blank"
                rel="noopener noreferrer"
                className="bg-gradient-to-br from-teal-50 to-white rounded-lg p-4 shadow-sm hover:shadow-md transition-all border-2 border-transparent hover:border-teal-400 group text-left"
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="w-10 h-10 bg-teal-100 rounded-lg flex items-center justify-center">
                    <svg className="w-5 h-5 text-teal-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                    </svg>
                  </div>
                  <ArrowRight className="text-neutral-400 group-hover:text-teal-600 group-hover:translate-x-1 transition-all" size={16} />
                </div>
                <h3 className="text-base font-bold text-neutral-900 group-hover:text-teal-600 transition-colors mb-1">
                  SoC PPA Calculator
                </h3>
                <p className="text-neutral-600 text-xs leading-snug">
                  Create custom SoC configs and experiment with PPA
                </p>
              </a>

              {/* Power Performance Curves */}
              <a
                href="http://mipsweb.mipstec.com/mips/test/ipdb/VF%20Analysis/index.html"
                target="_blank"
                rel="noopener noreferrer"
                className="bg-gradient-to-br from-lime-50 to-white rounded-lg p-4 shadow-sm hover:shadow-md transition-all border-2 border-transparent hover:border-lime-400 group text-left"
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="w-10 h-10 bg-lime-100 rounded-lg flex items-center justify-center">
                    <svg className="w-5 h-5 text-lime-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                    </svg>
                  </div>
                  <ArrowRight className="text-neutral-400 group-hover:text-lime-600 group-hover:translate-x-1 transition-all" size={16} />
                </div>
                <h3 className="text-base font-bold text-neutral-900 group-hover:text-lime-600 transition-colors mb-1">
                  Power Performance Curves
                </h3>
                <p className="text-neutral-600 text-xs leading-snug">
                  Analyze power v/s performance of various MIPS/non-MIPS cores
                </p>
              </a>

              {/* Run Tracking Summary */}
              <a
                href="https://eng.mipstec.com/grafana/d/06702d07-4cee-4bad-8515-5dbed1e3b9fa/run-tracking-summary"
                target="_blank"
                rel="noopener noreferrer"
                className="bg-gradient-to-br from-cyan-50 to-white rounded-lg p-4 shadow-sm hover:shadow-md transition-all border-2 border-transparent hover:border-cyan-400 group text-left"
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="w-10 h-10 bg-cyan-100 rounded-lg flex items-center justify-center">
                    <svg className="w-5 h-5 text-cyan-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                    </svg>
                  </div>
                  <ArrowRight className="text-neutral-400 group-hover:text-cyan-600 group-hover:translate-x-1 transition-all" size={16} />
                </div>
                <h3 className="text-base font-bold text-neutral-900 group-hover:text-cyan-600 transition-colors mb-1">
                  Run Tracking Summary
                </h3>
                <p className="text-neutral-600 text-xs leading-snug">
                  Tracks PPA of all PD runs across different programs
                </p>
              </a>

              {/* Power Deep Dive */}
              <a
                href="https://eng.mipstec.com/grafana/d/791473df-1681-462c-a5b2-944308ef3c5f/deep-dive"
                target="_blank"
                rel="noopener noreferrer"
                className="bg-gradient-to-br from-sky-50 to-white rounded-lg p-4 shadow-sm hover:shadow-md transition-all border-2 border-transparent hover:border-sky-400 group text-left"
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="w-10 h-10 bg-sky-100 rounded-lg flex items-center justify-center">
                    <svg className="w-5 h-5 text-sky-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                    </svg>
                  </div>
                  <ArrowRight className="text-neutral-400 group-hover:text-sky-600 group-hover:translate-x-1 transition-all" size={16} />
                </div>
                <h3 className="text-base font-bold text-neutral-900 group-hover:text-sky-600 transition-colors mb-1">
                  Power Deep Dive
                </h3>
                <p className="text-neutral-600 text-xs leading-snug">
                  Drilldown hierarchies for power analysis
                </p>
              </a>
            </div>
          </div>

          {/* EDA Licensing Dashboard - Compact */}
          <div className="bg-card rounded-xl shadow-lg p-6 border border-orange-100">
            <div className="flex items-center justify-between">
              <div className="flex items-center">
                <div className="w-12 h-12 bg-gradient-to-br from-orange-500 to-amber-600 rounded-lg flex items-center justify-center mr-3">
                  <BarChart3 className="text-white" size={24} />
                </div>
                <div>
                  <h2 className="text-2xl font-bold text-neutral-900">EDA Licensing Dashboard</h2>
                  <p className="text-orange-700 text-sm font-medium">Monitor licenses & grid utilization</p>
                </div>
              </div>

              <a
                href="https://eda-dashboard.mips.com/saml"
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:inline-flex items-center space-x-2 bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-700 hover:to-amber-700 text-white px-6 py-3 rounded-lg font-semibold transition-all hover:scale-105 shadow-md group"
              >
                <span>Open Dashboard</span>
                <ArrowRight className="group-hover:translate-x-1 transition-transform" size={18} />
              </a>
            </div>

            {/* Mobile Button */}
            <a
              href="https://eda-dashboard.mips.com/saml"
              target="_blank"
              rel="noopener noreferrer"
              className="sm:hidden flex items-center justify-center space-x-2 bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-700 hover:to-amber-700 text-white px-6 py-3 rounded-lg font-semibold transition-all mt-4 shadow-md group"
            >
              <span>Open Dashboard</span>
              <ArrowRight className="group-hover:translate-x-1 transition-transform" size={18} />
            </a>
          </div>

          {/* ECR Credentials Section */}
          <div className="bg-card rounded-xl shadow-lg p-6 border border-cyan-100">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center flex-1">
                <div className="w-12 h-12 bg-gradient-to-br from-cyan-500 to-blue-600 rounded-lg flex items-center justify-center mr-3">
                  <Server className="text-white" size={24} />
                </div>
                <div>
                  <h2 className="text-2xl font-bold text-neutral-900">Atlas Explorer Containers</h2>
                  <p className="text-cyan-700 text-sm font-medium">Docker container registry access</p>
                </div>
              </div>

              <div className="flex items-center space-x-2">
                <button
                  onClick={getECRCredentials}
                  disabled={ecrLoading}
                  className="hidden sm:inline-flex items-center space-x-2 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-700 hover:to-blue-700 disabled:from-neutral-400 disabled:to-neutral-500 text-white px-6 py-3 rounded-lg font-semibold transition-all hover:scale-105 shadow-md group disabled:cursor-not-allowed"
                >
                  <span>{ecrLoading ? 'Loading...' : 'Get Credentials'}</span>
                  {!ecrLoading && <ArrowRight className="group-hover:translate-x-1 transition-transform" size={18} />}
                </button>
              </div>
            </div>

            {ecrExpanded && (
              <>
                {/* Mobile Button */}
                <button
                  onClick={getECRCredentials}
                  disabled={ecrLoading}
                  className="sm:hidden w-full flex items-center justify-center space-x-2 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-700 hover:to-blue-700 disabled:from-neutral-400 disabled:to-neutral-500 text-white px-6 py-3 rounded-lg font-semibold transition-all shadow-md group disabled:cursor-not-allowed mb-4"
                >
                  <span>{ecrLoading ? 'Loading...' : 'Get Credentials'}</span>
                  {!ecrLoading && <ArrowRight className="group-hover:translate-x-1 transition-transform" size={18} />}
                </button>

                {/* Error Message */}
                {ecrError && (
                  <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg mb-4">
                    {ecrError}
                  </div>
                )}

                {/* Success Message */}
                {ecrSuccess && (
                  <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-lg mb-4">
                    {ecrSuccess}
                  </div>
                )}

                {/* Copy Success Message */}
                {copySuccess && (
                  <div className="bg-blue-50 border border-blue-200 text-blue-700 px-4 py-3 rounded-lg mb-4">
                    {copySuccess}
                  </div>
                )}

                {/* Credentials Display */}
                {ecrCredentials && (
                  <div className="space-y-4">
                    <div className="bg-gradient-to-br from-cyan-50 to-blue-50 rounded-lg p-4 border border-cyan-200">
                      <div className="grid gap-4">
                        {/* Registry */}
                        <div>
                          <label className="block text-sm font-semibold text-neutral-700 mb-2">Registry</label>
                          <div className="flex items-center space-x-2">
                            <input
                              type="text"
                              value={ecrCredentials.registry}
                              readOnly
                              className="flex-1 bg-card border border-border rounded-lg px-3 py-2 text-sm font-mono"
                            />
                            <button
                              onClick={() => copyToClipboard(ecrCredentials.registry, 'Registry')}
                              className="p-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg transition-colors"
                            >
                              <Copy size={18} />
                            </button>
                          </div>
                        </div>

                        {/* Username */}
                        <div>
                          <label className="block text-sm font-semibold text-neutral-700 mb-2">Username</label>
                          <div className="flex items-center space-x-2">
                            <input
                              type="text"
                              value={ecrCredentials.username}
                              readOnly
                              className="flex-1 bg-card border border-border rounded-lg px-3 py-2 text-sm font-mono"
                            />
                            <button
                              onClick={() => copyToClipboard(ecrCredentials.username, 'Username')}
                              className="p-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg transition-colors"
                            >
                              <Copy size={18} />
                            </button>
                          </div>
                        </div>

                        {/* Password */}
                        <div>
                          <label className="block text-sm font-semibold text-neutral-700 mb-2">Password</label>
                          <div className="flex items-center space-x-2">
                            <input
                              type="password"
                              value={ecrCredentials.password}
                              readOnly
                              className="flex-1 bg-card border border-border rounded-lg px-3 py-2 text-sm font-mono"
                            />
                            <button
                              onClick={() => copyToClipboard(ecrCredentials.password, 'Password')}
                              className="p-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg transition-colors"
                            >
                              <Copy size={18} />
                            </button>
                          </div>
                        </div>

                        {/* Expiration */}
                        <div>
                          <label className="block text-sm font-semibold text-neutral-700 mb-2">Expires</label>
                          <div className="bg-card border border-border rounded-lg px-3 py-2 text-sm">
                            {new Date(ecrCredentials.expiresAt).toLocaleString()}
                            <span className="text-cyan-700 font-semibold ml-2">
                              ({getTimeRemaining(ecrCredentials.expiresAt)})
                            </span>
                          </div>
                        </div>

                        {/* Docker Login Command */}
                        <div>
                          <label className="block text-sm font-semibold text-neutral-700 mb-2">Docker Login Command</label>
                          <div className="flex items-start space-x-2">
                            <textarea
                              value={getDockerCommand()}
                              readOnly
                              rows={3}
                              className="flex-1 bg-card border border-border rounded-lg px-3 py-2 text-xs font-mono resize-none"
                            />
                            <button
                              onClick={() => copyToClipboard(getDockerCommand(), 'Docker command')}
                              className="p-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg transition-colors"
                            >
                              <Copy size={18} />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                      <p className="text-sm text-blue-800">
                        <strong>Note:</strong> These credentials are valid for 12 hours. Use the Docker login command to authenticate your Docker client with AWS ECR.
                      </p>
                    </div>

                    {/* Usage Instructions - shown WITH credentials */}
                    <div className="space-y-4 text-neutral-800 mt-4 pt-4 border-t border-cyan-200">
                      {/* Prerequisites */}
                      <div>
                        <h3 className="font-semibold text-neutral-900 mb-2">Prerequisites</h3>
                        <ul className="list-disc list-inside ml-2 text-sm space-y-1">
                          <li>Install Docker (or Podman)</li>
                          <li>Install VS Code</li>
                          <li>Install VS Code Dev Containers extension</li>
                        </ul>
                      </div>

                      {/* Setup Instructions */}
                      <div>
                        <h3 className="font-semibold text-neutral-900 mb-2">Setup</h3>
                        <ol className="list-decimal list-inside ml-2 text-sm space-y-3">
                          <li>
                            <span className="font-medium">Authenticate ECR</span> by running this in command line:
                            <div className="bg-neutral-100 rounded-lg p-3 mt-2 ml-6 font-mono text-xs text-blue-700 overflow-x-auto">
                              &lt;docker login command will appear here after generating credentials&gt;
                            </div>
                          </li>

                          <li>
                            <span className="font-medium">Use with Regular Docker</span>
                            <ul className="list-disc list-inside ml-6 mt-2 space-y-2">
                              <li>
                                Pull the image:
                                <div className="bg-neutral-100 rounded-lg p-3 mt-1 font-mono text-xs overflow-x-auto">
                                  docker pull 479320726900.dkr.ecr.us-east-2.amazonaws.com/midas/ae-container:ub24-v1.0
                                </div>
                              </li>
                              <li>
                                Run it:
                                <div className="bg-neutral-100 rounded-lg p-3 mt-1 font-mono text-xs overflow-x-auto">
                                  docker run -it 479320726900.dkr.ecr.us-east-2.amazonaws.com/midas/ae-container:ub24-v1.0
                                </div>
                              </li>
                            </ul>
                          </li>

                          <li>
                            <span className="font-medium">Use with VS Code Dev Container</span>
                            <ul className="list-disc list-inside ml-6 mt-2 space-y-1">
                              <li>Create folder: <code className="bg-neutral-100 px-1.5 py-0.5 rounded text-xs">.devcontainer/</code> in your workspace</li>
                              <li>Download <code className="bg-neutral-100 px-1.5 py-0.5 rounded text-xs">devcontainer.json</code> into: <code className="bg-neutral-100 px-1.5 py-0.5 rounded text-xs">.devcontainer/devcontainer.json</code></li>
                              <li>Open the project in VS Code</li>
                              <li>Run: <code className="bg-neutral-100 px-1.5 py-0.5 rounded text-xs">F1 → "Dev Containers: Reopen in Container"</code></li>
                            </ul>
                          </li>
                        </ol>
                      </div>

                      {/* Sample devcontainer.json */}
                      <div>
                        <h3 className="font-semibold text-neutral-900 mb-2">Sample <code className="text-sm">devcontainer.json</code></h3>
                        <pre className="bg-neutral-900 text-neutral-100 rounded-lg p-4 overflow-x-auto text-xs leading-relaxed">
                          {`{
  "name": "Atlas Explorer Development Container",
  "image": "479320726900.dkr.ecr.us-east-2.amazonaws.com/midas/ae-container:ub24-v1.0",
  "remoteUser": "ae",
  "workspaceFolder": "/home/ae",
  "customizations": {
    "vscode": {
      "extensions": [
        "mips.atlasexplorer",
        "eclipse-cdt.vscode-trace-extension",
        "eclipse-cdt.vscode-trace-server",
        "ms-python.python",
        "ms-azuretools.vscode-docker"
      ],
      "settings": {
        "settingsSync.ignoredExtensions": [
          "eclipse-cdt.vscode-trace-extension",
          "eclipse-cdt.vscode-trace-server",
          "mips.atlasexplorer"
        ]
      }
    }
  }
}`}</pre>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Collapse/Expand button at bottom - only show after credentials are generated */}
            {ecrCredentials && (
              <div className="mt-4 pt-4 border-t border-cyan-100 flex justify-center">
                <button
                  onClick={() => setEcrExpanded(!ecrExpanded)}
                  className="flex items-center space-x-2 px-4 py-2 hover:bg-cyan-50 rounded-lg transition-colors text-cyan-700 font-medium"
                  aria-label={ecrExpanded ? 'Collapse section' : 'Expand section'}
                >
                  <span>{ecrExpanded ? 'Collapse' : 'Expand'}</span>
                  {ecrExpanded ? (
                    <ChevronUp className="text-cyan-600" size={20} />
                  ) : (
                    <ChevronDown className="text-cyan-600" size={20} />
                  )}
                </button>
              </div>
            )}
          </div>

        </div>
      </main>
    </div>
  );
}
