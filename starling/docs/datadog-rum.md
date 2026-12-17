## Important Implementation Notes


in page layout.tsx add initializer

import { DatadogInit } from '@/components/DatadogInit'
export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={cn("font-sans", geist.variable)}>
      <body className={inter.className}>
        <DatadogInit />
        <noscript>You need to enable JavaScript to run this app.</noscript>
        <div id="root">
          <Providers>
            <MsalProviderWrapper>
              {children}
            </MsalProviderWrapper>
          </Providers>
        </div>
      </body>
    </html>
  )
}

- All helper functions first check whether Datadog has already been initialized.
- If Datadog is not initialized, the helper safely does nothing.
- That means calling `trackDatadogAction()` or `trackDatadogError()` before initialization will not crash the app, but it also will not send anything to Datadog.
- `trackUserInteractions`, `trackResources`, and `trackLongTasks` are enabled in `initDatadog()`, so Datadog is already collecting standard browser interaction and performance data in addition to custom events.
- `defaultPrivacyLevel` is set to `mask-user-input`, which helps avoid exposing typed user input in RUM data.

## How Someone Else Can Use This

simple rulebook:

- use `trackDatadogAction()` when the user does something important
- use `trackDatadogError()` when something fails and you want it visible in Datadog
- use `setDatadogUser()` when you know who the logged-in user is
- use `clearDatadogUser()` when the user logs out or no longer exists in session state

In simple terms:

- actions = "user did something"
- errors = "something went wrong"
- user helpers = "who was using the app when it happened"

## Common Usage Examples

### 1. Track a button click

Use this when a click matters to the business flow, navigation, or debugging.

Example:

    ```tsx
import { trackDatadogAction } from '@/lib/datadog';

<button
  onClick={() => {
    trackDatadogAction('download_report_clicked', {
      page: window.location.pathname,
      section: 'reports',
      report_type: 'monthly',
    });
  }}
>
  Download Report
</button>
```

What this does in simple words:

- sends a custom event to Datadog saying the button was clicked
- adds extra details about where it happened
- helps answer questions like "are people using this button?" and "where was the click made?"

### 2. Track a link click

Use this for important navigation links, especially if they lead to login, payment, onboarding, or external tools.

Example:

```tsx
import Link from 'next/link';
import { trackDatadogAction } from '@/lib/datadog';

<Link
  href="/login"
  onClick={() =>
    trackDatadogAction('login_link_clicked', {
      page: window.location.pathname,
      target_path: '/login',
      source: 'header',
    })
  }
>
  Login
</Link>
```

### 3. Track an error in a `try/catch`

Use this when an API call, form submit, login flow, or important UI action fails.

Example:

```tsx
import { trackDatadogError } from '@/lib/datadog';

try {
  const response = await fetch('/api/report');

  if (!response.ok) {
    throw new Error('Failed to load report');
  }
} catch (error) {
  trackDatadogError(error, {
    page: window.location.pathname,
    feature: 'reports',
    action: 'load_report',
  });
}
```

What this does in simple words:

- sends the error to Datadog
- includes details about which feature failed
- makes it easier to debug real user problems later

### 4. Track a form submission success

Use this when the user completes an important step.

Example:

```tsx
import { trackDatadogAction, trackDatadogError } from '@/lib/datadog';

const handleSubmit = async () => {
  try {
    await saveProfile();

    trackDatadogAction('profile_saved', {
      page: window.location.pathname,
      feature: 'profile',
    });
  } catch (error) {
    trackDatadogError(error, {
      page: window.location.pathname,
      feature: 'profile',
      action: 'save_profile',
    });
  }
};
```

### 5. Attach the current page URL

Datadog RUM already knows the current page/view in many cases, but adding page information inside custom context can still help when filtering custom actions and errors.

Example:

```tsx
trackDatadogAction('settings_tab_opened', {
  page: window.location.pathname,
  full_url: window.location.href,
  tab: 'security',
});
```

Simple explanation:

- `window.location.pathname` gives the path like `/dashboard`
- `window.location.href` gives the full page URL
- adding one or both can make custom events easier to search in Datadog

### 6. Set the logged-in user

Use this after login or when user session data becomes available.

Example:

```tsx
import { setDatadogUser } from '@/lib/datadog';

setDatadogUser({
  id: user.id,
  name: user.name,
  email: user.email,
});
```

### 7. Clear the user on logout

Use this when the app logs the user out or loses the active session.

Example:

```tsx
import { clearDatadogUser } from '@/lib/datadog';

clearDatadogUser();
```

## When To Use Which Helper

Use `trackDatadogAction()` for:

- button clicks that matter
- link clicks that matter
- successful form submissions
- onboarding milestones
- login or logout success
- important feature usage

Use `trackDatadogError()` for:

- failed API requests
- failed auth flows
- failed form submissions
- unexpected frontend exceptions
- any issue you want visible in Datadog for troubleshooting

Use `setDatadogUser()` for:

- successful login
- restoring a known logged-in session

Use `clearDatadogUser()` for:

- logout
- expired session
- anonymous or unauthenticated state

## Suggested Pattern For New Features

When building a new feature, a good pattern is:

1. set the Datadog user once the user session is known
2. add `trackDatadogAction()` for the important success or click events
3. add `trackDatadogError()` inside the `catch` path for failures
4. include small context fields like `page`, `feature`, `action`, or `target_path`

Example naming ideas:

- `invite_user_clicked`
- `invite_user_submitted`
- `invite_user_failed`
- `dashboard_filter_changed`
- `report_export_started`
- `report_export_failed`

## Quick Summary

- `<DatadogInit />` starts Datadog RUM for the browser session.
- `setDatadogUser()` and `clearDatadogUser()` attach or remove the current logged-in user from that session.
- `trackDatadogAction()` records important user actions.
- `trackDatadogError()` records important frontend errors.
- Current custom usage exists in the auth callback flow and the MIPS homepage portal buttons.


-----------------------------------------------------------------------

# Datadog RUM in Starling

This project uses Datadog RUM (Real User Monitoring) to understand what users do in the browser, where errors happen, and which user session an event belongs to.

In simple terms:

- RUM tells us what happened in the app while a real person was using it.
- It can capture page visits, clicks, frontend errors, network activity, and performance signals.
- In this project, we also add a small amount of custom tracking for important app actions.

## Where It Is Used

### 1. RUM initializer: `DatadogInit`

File: `src/components/DatadogInit.tsx`

This component runs once on the client and calls `initDatadog()`.

It is mounted in the root layout:

- `src/app/layout.tsx`

Why this matters:

- This is the "switch on Datadog" step.
- Without `<DatadogInit />`, Datadog RUM does not start.
- Once it starts, Datadog can begin recording browser-side activity for that session.

### 2. RUM setup and helper functions

File: `src/lib/datadog.ts`

This file contains:

- `initDatadog()`
- `setDatadogUser()`
- `clearDatadogUser()`
- `trackDatadogAction()`
- `trackDatadogError()`

It is the main shared utility for all Datadog RUM usage in the frontend.

### 3. User-to-session mapping: `DatadogUserSync`

File: `src/components/DatadogUserSync.tsx`

Mounted from:

- `src/components/Providers.tsx`

This component watches the logged-in MSAL account and updates Datadog with the current user details.

Why this matters :

- It tells Datadog which logged-in person the session belongs to.
- That makes it easier to answer questions like "which user saw this error?" or "which user clicked this button?"
- If no user is logged in, it clears the previous user information so Datadog does not keep showing the wrong person.

### 4. Auth callback tracking

File: `src/app/auth/callback/page.tsx`

Current usage:

- `trackDatadogAction('auth_callback_session_created', { return_to })`
- `trackDatadogError(error, { stage: 'auth_callback', path: window.location.pathname })`

Why this matters :

- When login succeeds and a session is created, we send a custom "success" event to Datadog.
- When login fails, we send the error to Datadog along with a little context about where it happened.
- This helps us debug sign-in problems without depending only on console logs.

### 5. Homepage button click tracking

File: `src/components/MipsHomepage.tsx`

Current usage:

- `trackDatadogAction('customer_portal_button_clicked', { location, target_path })`

This is used for:

- Desktop customer portal button
- Mobile customer portal button

Why this matters :

- It tells Datadog that a user clicked the portal button.
- The extra context shows where they clicked it from, such as desktop or mobile.
- This helps us understand feature usage and user behavior.

## What Each Helper Does

### `initDatadog()`

Technical behavior:

- Runs only in the browser.
- Prevents duplicate initialization with `hasInitializedDatadog`.
- Reads Datadog settings from environment variables.
- Starts `datadogRum.init(...)`.
- Optionally starts session replay recording.

Layman explanation:

- This function starts Datadog for the current browser session.
- Think of it as opening the monitoring session so Datadog can watch what happens on the page.
- It only starts once, even if React renders components again.

### `setDatadogUser(user)`

Technical behavior:

- Calls `datadogRum.setUser(...)` after RUM has been initialized.
- Sends `id`, `name`, and `email` to Datadog.
- Falls back to `email`, `name`, or `'anonymous'` if `id` is missing.

Layman explanation:

- This tells Datadog who the current user is.
- It is like attaching a name tag to the monitoring session.
- After this, actions and errors in Datadog can be connected to that user.

### `clearDatadogUser()`

Technical behavior:

- Calls `datadogRum.clearUser()` after RUM has been initialized.

Layman explanation:

- This removes the user's name tag from Datadog.
- We use it when no user is logged in, so old user data does not stick to a new anonymous session.

### `trackDatadogAction(name, context?)`

Technical behavior:

- Calls `datadogRum.addAction(name, context)` after RUM has been initialized.
- Sends a custom action name plus optional metadata.

Layman explanation:

- This records that a user did something important in the app.
- Examples: clicked a button, completed a step, opened a screen.
- The `context` adds extra details, like where the click happened or where the user was going next.

Current examples in this project:

- `customer_portal_button_clicked`
- `auth_callback_session_created`

### `trackDatadogError(error, context?)`

Technical behavior:

- Converts the incoming value into an `Error`.
- Calls `datadogRum.addError(...)` after RUM has been initialized.
- Sends optional metadata along with the error.

Layman explanation:

- This tells Datadog that something went wrong in the app.
- It helps us see frontend problems in one place instead of relying only on local browser logs.
- The extra context helps explain where the problem happened.

Current example in this project:

- Auth callback failure on `src/app/auth/callback/page.tsx`

## Initialization Flow

The current flow is:

1. `src/app/layout.tsx` renders `<DatadogInit />`
2. `src/components/DatadogInit.tsx` calls `initDatadog()`
3. `src/components/Providers.tsx` renders `<DatadogUserSync />`
4. `src/components/DatadogUserSync.tsx` sets or clears the Datadog user based on MSAL account state
5. Individual screens call `trackDatadogAction()` or `trackDatadogError()` when something important happens

### Download Hub site load

Selecting a different Site ID starts a browser timer. The `download_hub_site_load`
RUM action is emitted after React commits the first usable package/product list,
or the completed empty state. This is a DOM-commit milestone, not a guarantee of
browser paint or completion of all background pages. The existing
`download_hub_site_visited` action remains unchanged.

The action context contains `site_id`, `milestone` (`first_content`), `outcome`
(`success`, `error`, or `cancelled`), and numeric `duration_ms`. A later
selection cancels an unfinished measurement; leaving Download Hub also cancels
it. Direct URL visits and selecting the already active site on the root page
are not timed. Errors after the first usable content are not included in this
first-content metric. Measurements use browser elapsed time, including time
spent in a background tab.

In RUM Explorer, inspect Actions with:

```
@action.name:download_hub_site_load @context.milestone:first_content @context.outcome:success
```

Create a numeric measure for `@context.duration_ms` in milliseconds if needed.
On the existing dashboard, add a RUM Actions timeseries with that filter and
three aggregations of the duration measure: average, P75, and P95. Apply the
desired application and environment filters. Add a separate count of matching
success actions for sample size; use the `error` and `cancelled` outcomes for
separate diagnostic counts. No historical durations exist before deployment.
Consider site ID sensitivity and tag cardinality before grouping or generating
custom metrics; RUM-generated metrics may incur additional charges.

## Environment Variables Used

Defined in the current setup:

- `NEXT_PUBLIC_DATADOG_APPLICATION_ID`
- `NEXT_PUBLIC_DATADOG_CLIENT_TOKEN`
- `NEXT_PUBLIC_DATADOG_SERVICE`
- `NEXT_PUBLIC_DATADOG_SESSION_REPLAY_SAMPLE_RATE`
- `NEXT_PUBLIC_DATADOG_ENABLE_SESSION_REPLAY`
- `NEXT_PUBLIC_DATADOG_ALLOWED_TRACING_URLS`
- `NEXT_PUBLIC_API_URL`
- `NEXT_PUBLIC_ENV`

What they mean in simple words:

- `APPLICATION_ID` and `CLIENT_TOKEN`: credentials Datadog needs to accept data from this app
- `SERVICE`: the app/service name shown in Datadog
- `SESSION_REPLAY_SAMPLE_RATE`: how many sessions should include replay recording
- `ENABLE_SESSION_REPLAY`: whether replay recording is allowed at all
- `ALLOWED_TRACING_URLS`: which API URLs are allowed for distributed tracing
- `API_URL`: backend URL, also reused as part of tracing setup
- `ENV`: environment label such as staging or production
