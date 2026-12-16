<?php

use App\Http\Controllers\Api\V1\Agent\AgentLoginController;
use App\Http\Controllers\Api\V1\Agent\AgentPlanningController;
use App\Http\Controllers\Api\V1\AI\CopilotAutomationController;
use App\Http\Controllers\Api\V1\AI\CopilotController;
use App\Http\Controllers\Api\V1\AI\CopilotReportingController;
use App\Http\Controllers\Api\V1\Attendance\AttendanceAgentController;
use App\Http\Controllers\Api\V1\Attendance\AttendanceManagementController;
use App\Http\Controllers\Api\V1\Attendance\AttendanceSettingsController;
use App\Http\Controllers\Api\V1\Auth\AdminLoginController;
use App\Http\Controllers\Api\V1\Auth\ForgotPasswordController;
use App\Http\Controllers\Api\V1\Auth\LogoutController;
use App\Http\Controllers\Api\V1\Auth\RegisterController;
use App\Http\Controllers\Api\V1\Auth\ResendOtpController;
use App\Http\Controllers\Api\V1\Auth\ResetPasswordController;
use App\Http\Controllers\Api\V1\Auth\SupportAccessController;
use App\Http\Controllers\Api\V1\Auth\VerifyEmailController;
use App\Http\Controllers\Api\V1\AvatarController;
use App\Http\Controllers\Api\V1\Billing\BillingChangePlanController;
use App\Http\Controllers\Api\V1\Billing\BillingCheckoutController;
use App\Http\Controllers\Api\V1\Billing\BillingPaymentMethodDefaultController;
use App\Http\Controllers\Api\V1\Billing\BillingPaymentMethodDetachController;
use App\Http\Controllers\Api\V1\Billing\BillingPaymentMethodsController;
use App\Http\Controllers\Api\V1\Billing\BillingPaymentMethodSetupController;
use App\Http\Controllers\Api\V1\Billing\BillingPlansController;
use App\Http\Controllers\Api\V1\Billing\BillingPortalController;
use App\Http\Controllers\Api\V1\Billing\BillingStatusController;
use App\Http\Controllers\Api\V1\Billing\BillingWebhookController;
use App\Http\Controllers\Api\V1\Billing\PaymentLinkController;
use App\Http\Controllers\Api\V1\Calendar\CalendarIntegrationController;
use App\Http\Controllers\Api\V1\Calendar\MeetingController;
use App\Http\Controllers\Api\V1\Calendar\UserCalendarIntegrationController;
use App\Http\Controllers\Api\V1\Company\CompanyLocationController;
use App\Http\Controllers\Api\V1\Company\CompanySettingsController;
use App\Http\Controllers\Api\V1\CountryController;
use App\Http\Controllers\Api\V1\Crm\CrmEmailController;
use App\Http\Controllers\Api\V1\Crm\LeadController;
use App\Http\Controllers\Api\V1\Crm\LeadFieldController;
use App\Http\Controllers\Api\V1\CurrencyController;
use App\Http\Controllers\Api\V1\Dashboard\DashboardOverviewController;
use App\Http\Controllers\Api\V1\Drive\DriveController;
use App\Http\Controllers\Api\V1\EmailAccountController;
use App\Http\Controllers\Api\V1\EmailAccountOAuthController;
use App\Http\Controllers\Api\V1\ResendInboundWebhookController;
use App\Http\Controllers\Api\V1\Enterprise\BookDemoController;
use App\Http\Controllers\Api\V1\Enterprise\CompleteFirstTimeSetupController;
use App\Http\Controllers\Api\V1\Enterprise\EnterpriseLoginController;
use App\Http\Controllers\Api\V1\Enterprise\SetupInfoController;
use App\Http\Controllers\Api\V1\Enterprise\VerifyCompanyIdController;
use App\Http\Controllers\Api\V1\FieldActivity\FieldActivityAgentController;
use App\Http\Controllers\Api\V1\FieldActivity\FieldActivityManagementController;
use App\Http\Controllers\Api\V1\FieldTrip\FieldTripController;
use App\Http\Controllers\Api\V1\FieldTrip\FieldTripReportController;
use App\Http\Controllers\Api\V1\GeographyController;
use App\Http\Controllers\Api\V1\HealthController;
use App\Http\Controllers\Api\V1\Internal\CompanyZoneController;
use App\Http\Controllers\Api\V1\Internal\InternalLoginController;
use App\Http\Controllers\Api\V1\Internal\InternalOnboardingController;
use App\Http\Controllers\Api\V1\Internal\InternalUserController;
use App\Http\Controllers\Api\V1\Kpi\AdminKpiStatusController;
use App\Http\Controllers\Api\V1\Kpi\KpiController;
use App\Http\Controllers\Api\V1\Kpi\KpiStatusController;
use App\Http\Controllers\Api\V1\Map\MapPoiDisplayController;
use App\Http\Controllers\Api\V1\Map\MapProviderController;
use App\Http\Controllers\Api\V1\MapCredit\MapCreditController;
use App\Http\Controllers\Api\V1\Mobile\MobileLoginController;
use App\Http\Controllers\Api\V1\Mobile\MobileSessionController;
use App\Http\Controllers\Api\V1\Notification\NotificationController;
use App\Http\Controllers\Api\V1\Notification\NotificationPreferenceController;
use App\Http\Controllers\Api\V1\Notification\PushSubscriptionController;
use App\Http\Controllers\Api\V1\Onboarding\WorkspaceController;
use App\Http\Controllers\Api\V1\Payroll\PayrollController;
use App\Http\Controllers\Api\V1\Places\PlaceRecentsController;
use App\Http\Controllers\Api\V1\Places\PlaceSearchController;
use App\Http\Controllers\Api\V1\Project\ProjectController;
use App\Http\Controllers\Api\V1\SalesEngine\SalesEngineAccessRequestController;
use App\Http\Controllers\Api\V1\SalesEngine\SalesEngineAssertionController;
use App\Http\Controllers\Api\V1\Task\AdminTaskStatusController;
use App\Http\Controllers\Api\V1\Task\AgentTaskController;
use App\Http\Controllers\Api\V1\Task\TaskAssignmentController;
use App\Http\Controllers\Api\V1\Task\TaskCommentController;
use App\Http\Controllers\Api\V1\Task\TaskController;
use App\Http\Controllers\Api\V1\Task\TaskProofController;
use App\Http\Controllers\Api\V1\Task\TaskStatusController;
use App\Http\Controllers\Api\V1\Task\TaskSubtaskController;
use App\Http\Controllers\Api\V1\Task\TaskTrackingController;
use App\Http\Controllers\Api\V1\Territory\TerritoryController;
use App\Http\Controllers\Api\V1\Tracking\AgentLocationController;
use App\Http\Controllers\Api\V1\Tracking\AgentPresenceController;
use App\Http\Controllers\Api\V1\Tracking\TrackingHealthController;
use App\Http\Controllers\Api\V1\Tracking\TrackingSocketAuthorizationController;
use App\Http\Controllers\Api\V1\User\MeController;
use App\Http\Controllers\Api\V1\User\ProfileController;
use App\Http\Controllers\Api\V1\Workforce\WorkforceSummaryController;
use Illuminate\Support\Facades\Route;

// Public
Route::get('/health', HealthController::class)->name('health');
Route::get('/avatars', [AvatarController::class, 'index'])
    ->middleware('throttle:api')
    ->name('avatars.index');
Route::get('/currencies', [CurrencyController::class, 'index'])
    ->middleware('throttle:api-heavy')
    ->name('currencies.index');
Route::get('/countries', [CountryController::class, 'index'])
    ->middleware('throttle:api-heavy')
    ->name('countries.index');
Route::get('/geography/states', [GeographyController::class, 'states'])
    ->middleware('throttle:api-heavy')
    ->name('geography.states');
Route::get('/geography/lgas', [GeographyController::class, 'lgas'])
    ->middleware('throttle:api-heavy')
    ->name('geography.lgas');
Route::get('/map/provider', MapProviderController::class)
    ->middleware('throttle:api-heavy')
    ->name('map.provider');

Route::post('/support-access/exchange', [SupportAccessController::class, 'exchange'])
    ->middleware('throttle:support-access')
    ->name('support-access.exchange');
Route::get('/calendar/integration/callback', [CalendarIntegrationController::class, 'callback'])
    ->middleware('throttle:api')
    ->name('calendar.integration.callback');
Route::get('/email-accounts/oauth/{provider}/callback', [EmailAccountOAuthController::class, 'callback'])
    ->whereIn('provider', ['google', 'microsoft', 'zoho'])
    ->middleware('throttle:api')
    ->name('email-accounts.oauth.callback');

Route::post('/billing/webhook', [BillingWebhookController::class, 'handleWebhook'])
    ->name('billing.webhook');

// Resend inbound (email.received) for CRM reply routing; verified by signature.
Route::post('/webhooks/resend/inbound', ResendInboundWebhookController::class)
    ->middleware('throttle:api')
    ->name('webhooks.resend.inbound');

Route::prefix('billing/payment-link')->name('billing.payment-link.')->group(function (): void {
    Route::get('/{token}', [PaymentLinkController::class, 'show'])
        ->middleware('throttle:api')
        ->name('show');
    Route::post('/{token}/checkout', [PaymentLinkController::class, 'checkout'])
        ->middleware('throttle:auth-sensitive')
        ->name('checkout');
});

Route::prefix('auth')->name('auth.')->group(function (): void {
    Route::post('/register', RegisterController::class)
        ->middleware('throttle:auth-register')
        ->name('register');

    Route::post('/verify-email', VerifyEmailController::class)
        ->middleware('throttle:auth-sensitive')
        ->name('verify-email');

    Route::post('/resend-otp', ResendOtpController::class)
        ->middleware('throttle:auth-resend-otp')
        ->name('resend-otp');

    Route::post('/forgot-password', ForgotPasswordController::class)
        ->middleware('throttle:auth-forgot-password')
        ->name('forgot-password');

    Route::get('/reset-password/{token}', [ResetPasswordController::class, 'validateToken'])
        ->middleware('throttle:api')
        ->name('reset-password.validate');

    Route::post('/reset-password', [ResetPasswordController::class, 'reset'])
        ->middleware('throttle:auth-sensitive')
        ->name('reset-password');

    // Unified admin login for self-serve and enterprise users
    Route::post('/login', AdminLoginController::class)
        ->middleware('throttle.login')
        ->name('login');
});

Route::prefix('enterprise')->name('enterprise.')->group(function (): void {
    Route::post('/demo-requests', BookDemoController::class)
        ->middleware('throttle:auth-sensitive')
        ->name('demo-requests.store');

    Route::post('/onboarding/verify-company-id', VerifyCompanyIdController::class)
        ->middleware('throttle:api')
        ->name('onboarding.verify-company-id');

    Route::get('/onboarding/setup-info', SetupInfoController::class)
        ->middleware('throttle:api')
        ->name('onboarding.setup-info');

    Route::post('/onboarding/complete', CompleteFirstTimeSetupController::class)
        ->middleware('throttle:auth-sensitive')
        ->name('onboarding.complete');

    // Deprecated: Use /api/auth/login instead
    Route::post('/login', EnterpriseLoginController::class)
        ->middleware('throttle.login')
        ->name('login');
});

Route::prefix('agent')->name('agent.')->group(function (): void {
    Route::post('/login', AgentLoginController::class)
        ->middleware('throttle.login')
        ->name('login');
});

Route::prefix('mobile')->name('mobile.')->group(function (): void {
    Route::post('/login', MobileLoginController::class)
        ->middleware('throttle.login')
        ->name('login');
});

Route::prefix('internal')->name('internal.')->group(function (): void {
    // Deprecated: use /api/v1/agent/login.
    Route::post('/login', InternalLoginController::class)
        ->middleware('throttle.login')
        ->name('login');

    Route::post('/onboarding/preview', [InternalOnboardingController::class, 'preview'])
        ->middleware('throttle:api')
        ->name('onboarding.preview');

    Route::post('/onboarding/complete', [InternalOnboardingController::class, 'complete'])
        ->middleware('throttle:auth-sensitive')
        ->name('onboarding.complete');
});

// Authenticated
Route::middleware(['auth:sanctum', 'support.access', 'account.active', 'subscription.active'])->group(function (): void {
    Route::get('/mobile/session', MobileSessionController::class)
        ->name('mobile.session');

    // Used by the realtime tracking relay to scope what a socket may receive.
    Route::get('/tracking/socket-authorization', TrackingSocketAuthorizationController::class)
        ->name('tracking.socket-authorization');

    // Field Trips: on-demand field tracking for every company member (agents and
    // managers). Not tied to clock-in. Ownership is enforced in FieldTripService.
    Route::prefix('field-trips')->name('field-trips.')->group(function (): void {
        Route::get('/current', [FieldTripController::class, 'current'])->name('current');
        Route::post('/', [FieldTripController::class, 'start'])
            ->middleware('throttle:api')
            ->name('start');
        Route::post('/{trip}/end', [FieldTripController::class, 'end'])
            ->middleware('throttle:api')
            ->name('end');
        Route::post('/{trip}/points', [FieldTripController::class, 'points'])
            ->whereNumber('trip')
            ->middleware('throttle:api-heavy')
            ->name('points');
        Route::post('/{trip}/health', [FieldTripController::class, 'health'])
            ->whereNumber('trip')
            ->middleware('throttle:api')
            ->name('health');
        // Stops and the day view for every member (managers take trips too);
        // the service checks the caller owns the trip / stop.
        Route::get('/today', [FieldTripController::class, 'today'])->name('today');
        Route::get('/pending-review', [FieldTripController::class, 'pendingReview'])->name('pending-review');
        Route::get('/{trip}/stops', [FieldTripController::class, 'stops'])
            ->whereNumber('trip')
            ->name('stops');
        Route::post('/stops/{stop}/classify', [FieldTripController::class, 'classifyStop'])
            ->whereNumber('stop')
            ->middleware('throttle:api')
            ->name('stops.classify');
        // Trip reports: record each stop, correct places, add missed stops,
        // attachments, submit (ownership checked in FieldTripReportService).
        Route::get('/reports/due', [FieldTripReportController::class, 'due'])->name('reports.due');
        Route::get('/{trip}/report', [FieldTripReportController::class, 'show'])
            ->whereNumber('trip')
            ->name('report.show');
        Route::post('/{trip}/report/submit', [FieldTripReportController::class, 'submit'])
            ->whereNumber('trip')
            ->middleware('throttle:api')
            ->name('report.submit');
        Route::post('/{trip}/stops', [FieldTripReportController::class, 'addStop'])
            ->whereNumber('trip')
            ->middleware('throttle:api')
            ->name('stops.store');
        Route::put('/stops/{stop}/record', [FieldTripReportController::class, 'record'])
            ->whereNumber('stop')
            ->middleware('throttle:api')
            ->name('stops.record');
        Route::delete('/stops/{stop}', [FieldTripReportController::class, 'deleteStop'])
            ->whereNumber('stop')
            ->middleware('throttle:api')
            ->name('stops.destroy');
        Route::post('/stops/{stop}/attachments', [FieldTripReportController::class, 'addAttachment'])
            ->whereNumber('stop')
            ->middleware('throttle:api-heavy')
            ->name('stops.attachments.store');
        Route::get('/attachments/{attachment}', [FieldTripReportController::class, 'showAttachment'])
            ->whereNumber('attachment')
            ->name('attachments.show');
        Route::delete('/attachments/{attachment}', [FieldTripReportController::class, 'deleteAttachment'])
            ->whereNumber('attachment')
            ->middleware('throttle:api')
            ->name('attachments.destroy');
    });

    Route::get('/support-access/status', [SupportAccessController::class, 'status'])
        ->name('support-access.status');
    Route::post('/support-access/end', [SupportAccessController::class, 'end'])
        ->middleware('throttle:support-access')
        ->name('support-access.end');

    Route::post('/auth/logout', LogoutController::class)->name('auth.logout');

    Route::prefix('billing')->name('billing.')->group(function (): void {
        Route::get('/status', BillingStatusController::class)->name('status');
        Route::get('/plans', BillingPlansController::class)->name('plans');
        Route::post('/checkout', BillingCheckoutController::class)->name('checkout');
        Route::post('/change-plan', BillingChangePlanController::class)->name('change-plan');
        Route::post('/portal', BillingPortalController::class)->name('portal');
        Route::post('/support-request', \App\Http\Controllers\Api\V1\Billing\PaymentSupportRequestController::class)
            ->middleware('throttle:auth-sensitive')
            ->name('support-request');
        Route::get('/payment-methods', [BillingPaymentMethodsController::class, 'index'])->name('payment-methods.index');
        Route::post('/payment-methods/setup', BillingPaymentMethodSetupController::class)->name('payment-methods.setup');
        Route::post('/payment-methods/{paymentMethodId}/default', BillingPaymentMethodDefaultController::class)->name('payment-methods.default');
        Route::delete('/payment-methods/{paymentMethodId}', BillingPaymentMethodDetachController::class)->name('payment-methods.detach');
    });

    Route::get('/map/poi-display', MapPoiDisplayController::class)->name('map.poi-display');

    Route::prefix('map-credits')->name('map-credits.')->group(function (): void {
        Route::get('/', [MapCreditController::class, 'show'])->name('show');
        Route::post('/consume', [MapCreditController::class, 'consume'])
            ->middleware('throttle:api')
            ->name('consume');
        Route::get('/transactions', [MapCreditController::class, 'transactions'])->name('transactions');
        Route::post('/topup/checkout', [MapCreditController::class, 'topupCheckout'])->name('topup.checkout');
    });

    Route::prefix('places')->name('places.')->middleware('throttle:api')->group(function (): void {
        Route::get('/autocomplete', [PlaceSearchController::class, 'autocomplete'])->name('autocomplete');
        Route::get('/search', [PlaceSearchController::class, 'search'])->name('search');
        Route::post('/nearby', [PlaceSearchController::class, 'nearby'])->name('nearby');
        Route::get('/details', [PlaceSearchController::class, 'details'])->name('details');
        Route::get('/geocode', [PlaceSearchController::class, 'geocode'])->name('geocode');
        Route::get('/reverse', [PlaceSearchController::class, 'reverse'])->name('reverse');
        Route::get('/recents', [PlaceRecentsController::class, 'index'])->name('recents.index');
        Route::post('/recents', [PlaceRecentsController::class, 'store'])->name('recents.store');
        Route::delete('/recents/{id}', [PlaceRecentsController::class, 'destroy'])->name('recents.destroy');
    });

    Route::prefix('company')->name('company.')->group(function (): void {
        Route::get('/settings', [CompanySettingsController::class, 'show'])->name('settings.show');
        Route::patch('/settings', [CompanySettingsController::class, 'update'])->name('settings.update');
    });

    Route::prefix('drive')->name('drive.')->group(function (): void {
        Route::get('/usage', [DriveController::class, 'usage'])->name('usage');
        Route::get('/folders', [DriveController::class, 'folders'])->name('folders.index');
        Route::post('/folders', [DriveController::class, 'storeFolder'])->name('folders.store');
        Route::patch('/folders/{folderId}', [DriveController::class, 'updateFolder'])->name('folders.update');
        Route::delete('/folders/{folderId}', [DriveController::class, 'destroyFolder'])->name('folders.destroy');
        Route::get('/files', [DriveController::class, 'files'])->name('files.index');
        Route::post('/files', [DriveController::class, 'storeFile'])
            ->middleware('throttle:api')
            ->name('files.store');
        Route::get('/files/{fileId}', [DriveController::class, 'showFile'])->name('files.show');
        Route::get('/files/{fileId}/download', [DriveController::class, 'downloadFile'])->name('files.download');
        Route::patch('/files/{fileId}', [DriveController::class, 'updateFile'])->name('files.update');
        Route::delete('/files/{fileId}', [DriveController::class, 'destroyFile'])->name('files.destroy');
        Route::put('/files/{fileId}/grants', [DriveController::class, 'syncGrants'])->name('files.grants.sync');
    });

    Route::prefix('user')->name('user.')->group(function (): void {
        Route::get('/me', MeController::class)->name('me');
        Route::get('/profile', [ProfileController::class, 'show'])->name('profile.show');
        Route::patch('/profile', [ProfileController::class, 'update'])->name('profile.update');
        Route::post('/profile/avatar', [ProfileController::class, 'updateAvatar'])
            ->middleware('throttle:api')
            ->name('profile.avatar.update');
    });

    Route::prefix('copilot')->name('copilot.')->group(function (): void {
        Route::post('/chat', [CopilotController::class, 'chat'])
            ->middleware(['throttle:api', 'throttle:ely'])
            ->name('chat');
        Route::post('/email/regenerate', [CopilotController::class, 'regenerateEmail'])
            ->middleware(['throttle:api', 'throttle:ely'])
            ->name('email.regenerate');
        Route::post('/email/enhance', [CopilotController::class, 'enhanceEmail'])
            ->middleware(['throttle:api', 'throttle:ely'])
            ->name('email.enhance');
        Route::post('/actions/{pending}/confirm', [\App\Http\Controllers\Api\V1\AI\ElyActionController::class, 'confirm'])
            ->middleware('throttle:api')
            ->name('actions.confirm');
        Route::post('/actions/{pending}/cancel', [\App\Http\Controllers\Api\V1\AI\ElyActionController::class, 'cancel'])
            ->middleware('throttle:api')
            ->name('actions.cancel');
        Route::post('/attachments', [\App\Http\Controllers\Api\V1\AI\ElyActionController::class, 'attach'])
            ->middleware(['throttle:api', 'throttle:ely'])
            ->name('attachments.store');
        Route::post('/actions/undo/{audit}', [\App\Http\Controllers\Api\V1\AI\ElyActionController::class, 'undo'])
            ->whereNumber('audit')
            ->middleware('throttle:api')
            ->name('actions.undo');
        Route::get('/assignees', [CopilotController::class, 'assignees'])
            ->middleware('throttle:api')
            ->name('assignees.index');
        Route::get('/threads/search', [CopilotController::class, 'search'])
            ->middleware('throttle:api')
            ->name('threads.search');
        Route::get('/threads', [CopilotController::class, 'index'])->middleware('throttle:api')->name('threads.index');
        Route::get('/threads/{thread}', [CopilotController::class, 'show'])->middleware('throttle:api')->name('threads.show');
        Route::get('/threads/{thread}/messages', [CopilotController::class, 'messages'])->middleware('throttle:api')->name('threads.messages.index');
        Route::delete('/threads/{thread}', [CopilotController::class, 'destroy'])->middleware('throttle:api')->name('threads.destroy');

        Route::get('/analytics/context-pack', [CopilotReportingController::class, 'contextPack'])
            ->middleware('throttle:api')
            ->name('analytics.context-pack');

        Route::post('/reports/weekly-summary', [CopilotReportingController::class, 'queueWeeklySummary'])
            ->middleware('throttle:api')
            ->name('reports.weekly-summary.queue');
        Route::get('/reports/weekly-summary/{reportId}', [CopilotReportingController::class, 'weeklySummaryStatus'])
            ->middleware('throttle:api')->name('reports.weekly-summary.status');
        Route::get('/reports/weekly-summary/{reportId}/download', [CopilotReportingController::class, 'downloadWeeklySummary'])
            ->middleware('throttle:api')->name('reports.weekly-summary.download');

        Route::post('/automations/preview', [CopilotAutomationController::class, 'preview'])
            ->middleware('throttle:api')
            ->name('automations.preview');
        Route::post('/automations', [CopilotAutomationController::class, 'store'])
            ->middleware('throttle:api')
            ->name('automations.store');
        Route::get('/automations', [CopilotAutomationController::class, 'index'])
            ->middleware('throttle:api')->name('automations.index');
        Route::post('/automations/{automation}/run', [CopilotAutomationController::class, 'run'])
            ->middleware('throttle:api')
            ->name('automations.run');

        Route::post('/voice/transcriptions', ['App\\Http\\Controllers\\Api\\V1\\AI\\CopilotInnovationController', 'transcribeVoice'])
            ->middleware(['throttle:api', 'throttle:ely'])
            ->name('voice.transcriptions.store');
        Route::post('/files/analyze', ['App\\Http\\Controllers\\Api\\V1\\AI\\CopilotInnovationController', 'analyzeFile'])
            ->middleware(['throttle:api', 'throttle:ely'])
            ->name('files.analyze');
        Route::post('/meetings/transcripts/summarize', ['App\\Http\\Controllers\\Api\\V1\\AI\\CopilotInnovationController', 'summarizeTranscript'])
            ->middleware(['throttle:api', 'throttle:ely'])
            ->name('meetings.transcripts.summarize');
        Route::get('/forecast/overview', ['App\\Http\\Controllers\\Api\\V1\\AI\\CopilotInnovationController', 'forecastOverview'])
            ->middleware('throttle:api')
            ->name('forecast.overview');
    });

    Route::prefix('onboarding')->name('onboarding.')->group(function (): void {
        Route::post('/workspace', [WorkspaceController::class, 'store'])
            ->middleware('throttle:api')
            ->name('workspace');
    });

    Route::prefix('notifications')->name('notifications.')->group(function (): void {
        Route::get('/', [NotificationController::class, 'index'])->name('index');
        Route::get('/history', [NotificationController::class, 'history'])->name('history');
        Route::get('/unread-count', [NotificationController::class, 'unreadCount'])->name('unread-count');
        Route::patch('/read', [NotificationController::class, 'markRead'])->name('read');
        Route::patch('/unread', [NotificationController::class, 'markUnread'])->name('unread');
        Route::patch('/read-all', [NotificationController::class, 'markAllRead'])->name('read-all');
        Route::delete('/{notification}', [NotificationController::class, 'destroy'])->name('destroy');

        Route::get('/preferences', [NotificationPreferenceController::class, 'index'])->name('preferences.index');
        Route::put('/preferences', [NotificationPreferenceController::class, 'update'])->name('preferences.update');

        Route::get('/push-subscriptions', [PushSubscriptionController::class, 'index'])->name('push-subscriptions.index');
        Route::post('/push-subscriptions', [PushSubscriptionController::class, 'store'])->name('push-subscriptions.store');
        Route::post('/push-subscriptions/refresh', [PushSubscriptionController::class, 'refresh'])
            ->name('push-subscriptions.refresh');
        Route::delete('/push-subscriptions', [PushSubscriptionController::class, 'destroy'])
            ->name('push-subscriptions.destroy');
    });

    Route::prefix('calendar/integration')->name('calendar.integration.')->group(function (): void {
        Route::get('/status', [CalendarIntegrationController::class, 'status'])->name('status');
        Route::post('/connect-url', [CalendarIntegrationController::class, 'connectUrl'])
            ->middleware('throttle:api')
            ->name('connect-url');
        Route::post('/switch-url', [CalendarIntegrationController::class, 'switchUrl'])
            ->middleware('throttle:api')
            ->name('switch-url');
        Route::post('/reconnect-url', [CalendarIntegrationController::class, 'reconnectUrl'])
            ->middleware('throttle:api')
            ->name('reconnect-url');
        Route::delete('/disconnect', [CalendarIntegrationController::class, 'disconnect'])
            ->middleware('throttle:api')
            ->name('disconnect');
    });

    Route::prefix('calendar/user-integration')->name('calendar.user_integration.')->group(function (): void {
        Route::get('/status', [UserCalendarIntegrationController::class, 'status'])->name('status');
        Route::post('/connect-url', [UserCalendarIntegrationController::class, 'connectUrl'])
            ->middleware('throttle:api')
            ->name('connect-url');
        Route::post('/switch-url', [UserCalendarIntegrationController::class, 'switchUrl'])
            ->middleware('throttle:api')
            ->name('switch-url');
        Route::post('/reconnect-url', [UserCalendarIntegrationController::class, 'reconnectUrl'])
            ->middleware('throttle:api')
            ->name('reconnect-url');
        Route::delete('/disconnect', [UserCalendarIntegrationController::class, 'disconnect'])
            ->middleware('throttle:api')
            ->name('disconnect');
    });

    Route::prefix('meetings')->name('meetings.')->group(function (): void {
        Route::get('/', [MeetingController::class, 'index'])->name('index');
        Route::get('/attendees', [MeetingController::class, 'attendees'])
            ->middleware('throttle:api')
            ->name('attendees');
        Route::post('/', [MeetingController::class, 'store'])
            ->middleware('throttle:api')
            ->name('store');
        Route::get('/{meeting}', [MeetingController::class, 'show'])->name('show');
        Route::patch('/{meeting}', [MeetingController::class, 'update'])
            ->middleware('throttle:api')
            ->name('update');
        Route::post('/{meeting}/cancel', [MeetingController::class, 'cancel'])
            ->middleware('throttle:api')
            ->name('cancel');
        Route::delete('/{meeting}', [MeetingController::class, 'destroy'])
            ->middleware('throttle:api')
            ->name('destroy');
        Route::post('/{meeting}/resync', [MeetingController::class, 'resync'])
            ->middleware('throttle:api')
            ->name('resync');
    });

    // Canonical management endpoints.
    Route::prefix('admin')
        ->name('admin-api.')
        ->middleware('access.role:management')
        ->group(function (): void {
            Route::prefix('tasks')->name('tasks.')->group(function (): void {
                Route::get('/', [TaskController::class, 'index'])->name('index');
                Route::get('/assignees', [TaskController::class, 'assignees'])->name('assignees.index');
                Route::get('/observer-candidates', [TaskController::class, 'observerCandidates'])->name('observer-candidates.index');
                Route::post('/', [TaskController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('store');
                Route::get('/reassignments/inbox', [TaskAssignmentController::class, 'inbox'])->name('reassignments.inbox');
                Route::post('/reassignments/{reassignment}/accept', [TaskAssignmentController::class, 'accept'])
                    ->name('reassignments.accept');
                Route::post('/reassignments/{reassignment}/reject', [TaskAssignmentController::class, 'reject'])
                    ->name('reassignments.reject');
                Route::get('/{task}', [TaskController::class, 'show'])->name('show');
                Route::patch('/{task}', [TaskController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('update');
                Route::delete('/{task}', [TaskController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('destroy');
                Route::get('/{task}/route', [TaskTrackingController::class, 'route'])->name('route');
                Route::get('/{task}/comments', [TaskCommentController::class, 'index'])->name('comments.index');
                Route::post('/{task}/comments', [TaskCommentController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('comments.store');
                Route::post('/{task}/subtasks', [TaskSubtaskController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('subtasks.store');
                Route::patch('/{task}/subtasks/reorder', [TaskSubtaskController::class, 'reorder'])
                    ->middleware('throttle:api')
                    ->name('subtasks.reorder');
                Route::patch('/{task}/subtasks/{subtask}', [TaskSubtaskController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('subtasks.update');
                Route::patch('/{task}/subtasks/{subtask}/complete', [TaskSubtaskController::class, 'complete'])
                    ->middleware('throttle:api')
                    ->name('subtasks.complete');
                Route::delete('/{task}/subtasks/{subtask}', [TaskSubtaskController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('subtasks.destroy');
                Route::patch('/{task}/assign', [TaskAssignmentController::class, 'update'])->name('assign');
                Route::patch('/{task}/status', [AdminTaskStatusController::class, 'update'])->name('status.update');
                Route::get('/{task}/proofs/{proof}', [TaskProofController::class, 'show'])->name('proofs.show');
                Route::post('/{task}/proofs/{proof}', [TaskProofController::class, 'replace'])
                    ->middleware('throttle:api-heavy')
                    ->name('proofs.replace');
            });

            Route::prefix('kpis')->name('kpis.')->group(function (): void {
                Route::get('/', [KpiController::class, 'index'])->name('index');
                Route::post('/', [KpiController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('store');
                Route::get('/{kpi}', [KpiController::class, 'show'])->name('show');
                Route::patch('/{kpi}', [KpiController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('update');
                Route::delete('/{kpi}', [KpiController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('destroy');
                Route::patch('/{kpi}/status', [AdminKpiStatusController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('status.update');
            });

            Route::prefix('projects')->name('projects.')->group(function (): void {
                Route::get('/', [ProjectController::class, 'index'])->name('index');
                Route::post('/', [ProjectController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('store');
                Route::get('/{project}', [ProjectController::class, 'show'])->name('show');
                Route::patch('/{project}', [ProjectController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('update');
            });

            Route::prefix('payroll')->name('payroll.')->group(function (): void {
                Route::get('/', [PayrollController::class, 'index'])->name('index');
                Route::get('/overview', [PayrollController::class, 'overview'])->name('overview');
                Route::get('/export', [PayrollController::class, 'export'])->name('export');
                Route::get('/agents', [PayrollController::class, 'agents'])->name('agents.index');
                Route::get('/agents/{user}', [PayrollController::class, 'agentProfile'])->name('agents.show');
                Route::patch('/agents/{user}', [PayrollController::class, 'updateAgentPayroll'])
                    ->middleware('throttle:api')
                    ->name('agents.update');
                Route::patch('/agents/{user}/approval', [PayrollController::class, 'approveAgentPayroll'])
                    ->middleware('throttle:api')
                    ->name('agents.approval');
                Route::post('/', [PayrollController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('store');
                Route::put('/{payrollSetting}', [PayrollController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('update');
            });

            Route::prefix('attendance')->name('attendance.')->group(function (): void {
                Route::get('/settings', [AttendanceSettingsController::class, 'show'])->name('settings.show');
                Route::put('/settings', [AttendanceSettingsController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('settings.update');
                Route::get('/metrics', [AttendanceManagementController::class, 'metrics'])->name('metrics');
                Route::get('/records', [AttendanceManagementController::class, 'index'])->name('records.index');
                Route::get('/agents/{agent}/history', [AttendanceManagementController::class, 'agentHistory'])
                    ->name('agents.history');
                Route::get('/payroll-summaries', [AttendanceManagementController::class, 'payrollSummaries'])
                    ->name('payroll-summaries.index');
                Route::post('/payroll-summaries/generate', [AttendanceManagementController::class, 'generatePayroll'])
                    ->middleware('throttle:api')
                    ->name('payroll-summaries.generate');
                Route::get('/map-snapshots', [AttendanceManagementController::class, 'mapSnapshots'])
                    ->name('map-snapshots');
            });

            Route::prefix('field-activity')->name('field-activity.')->group(function (): void {
                Route::get('/settings', [FieldActivityManagementController::class, 'settings'])
                    ->name('settings.show');
                Route::put('/settings', [FieldActivityManagementController::class, 'updateSettings'])
                    ->middleware('throttle:api')
                    ->name('settings.update');
                Route::get('/analytics', [FieldActivityManagementController::class, 'analytics'])
                    ->name('analytics');
                Route::post('/alerts/scan', [FieldActivityManagementController::class, 'runAlerts'])
                    ->middleware('throttle:api')
                    ->name('alerts.scan');
                Route::get('/agents/{agent}/journeys', [FieldActivityManagementController::class, 'agentJourneys'])
                    ->name('agents.journeys');
                Route::get('/journeys/{session}', [FieldActivityManagementController::class, 'showJourney'])
                    ->name('journeys.show');
                Route::get('/live', [FieldActivityManagementController::class, 'live'])
                    ->name('live');
            });

            Route::prefix('internal-users')->name('internal-users.')->group(function (): void {
                Route::get('/zones', [CompanyZoneController::class, 'index'])
                    ->middleware('throttle:api')
                    ->name('zones.index');
                Route::post('/zones', [CompanyZoneController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('zones.store');
                Route::patch('/zones/{zone}', [CompanyZoneController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('zones.update');
                Route::delete('/zones/{zone}', [CompanyZoneController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('zones.destroy');

                Route::get('/', [InternalUserController::class, 'index'])
                    ->middleware('throttle:api')
                    ->name('index');

                Route::get('/onboarding-status', [InternalUserController::class, 'onboardingStatus'])
                    ->middleware('throttle:api')
                    ->name('onboarding-status');

                // Owners, admins and supervisors selectable as an agent's supervisor.
                Route::get('/supervisor-candidates', [InternalUserController::class, 'supervisorCandidates'])
                    ->middleware('throttle:api')
                    ->name('supervisor-candidates');

                Route::get('/audit-logs', [InternalUserController::class, 'auditLogs'])
                    ->middleware('throttle:api')
                    ->name('audit-logs');

                Route::post('/', [InternalUserController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('store');

                Route::post('/{user}/invite', [InternalUserController::class, 'resendInvite'])
                    ->middleware('throttle:api')
                    ->name('invite');

                Route::patch('/{user}', [InternalUserController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('update');

                Route::patch('/{user}/supervisor', [InternalUserController::class, 'assignSupervisor'])
                    ->middleware('throttle:api')
                    ->name('supervisor.assign');

                Route::post('/{user}/suspend', [InternalUserController::class, 'suspend'])
                    ->middleware('throttle:api')
                    ->name('suspend');

                Route::post('/{user}/reactivate', [InternalUserController::class, 'reactivate'])
                    ->middleware('throttle:api')
                    ->name('reactivate');

                Route::delete('/{user}', [InternalUserController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('destroy');
            });

            Route::prefix('crm')->name('crm.')->group(function (): void {
                Route::get('/leads', [LeadController::class, 'index'])->name('leads.index');
                Route::get('/assignees', [LeadController::class, 'assignees'])->name('assignees.index');
                Route::get('/leads/check-duplicate', [LeadController::class, 'checkDuplicate'])->name('leads.check-duplicate');
                Route::get('/leads/duplicates', [LeadController::class, 'duplicates'])->name('leads.duplicates');
                Route::post('/leads/merge-duplicates', [LeadController::class, 'mergeDuplicates'])
                    ->middleware('throttle:api')
                    ->name('leads.merge-duplicates');
                Route::get('/leads/suggest', [LeadController::class, 'suggest'])->name('leads.suggest');
                Route::post('/leads', [LeadController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('leads.store');
                Route::post('/leads/import', [LeadController::class, 'import'])
                    ->middleware('throttle:api')
                    ->name('leads.import');
                Route::post('/leads/bulk-delete', [LeadController::class, 'bulkDestroy'])
                    ->middleware('throttle:api')
                    ->name('leads.bulk-destroy');
                Route::post('/leads/import/preview', [LeadController::class, 'importPreview'])
                    ->middleware('throttle:api')
                    ->name('leads.import.preview');
                Route::get('/leads/export', [LeadController::class, 'export'])
                    ->middleware('throttle:api')
                    ->name('leads.export');
                Route::get('/leads/pipeline', [LeadController::class, 'pipeline'])->name('leads.pipeline');
                Route::get('/leads/analytics', [LeadController::class, 'leadsAnalytics'])->name('leads.analytics');
                Route::get('/leads/trend', [LeadController::class, 'leadsTrend'])->name('leads.trend');
                Route::get('/leads/agent-uploads-overview', [LeadController::class, 'agentUploadsOverview'])->name('leads.agent-uploads-overview');
                Route::get('/pipelines', [LeadController::class, 'pipelines'])->name('pipelines.index');
                Route::post('/pipelines', [LeadController::class, 'storePipeline'])
                    ->middleware('throttle:api')
                    ->name('pipelines.store');
                Route::patch('/pipelines/{pipeline}', [LeadController::class, 'updatePipeline'])
                    ->middleware('throttle:api')
                    ->name('pipelines.update');
                Route::post('/pipelines/{pipeline}/delete', [LeadController::class, 'deletePipeline'])
                    ->middleware('throttle:api')
                    ->name('pipelines.delete');
                Route::post('/pipelines/{pipeline}/set-default', [LeadController::class, 'setCompanyDefaultPipeline'])
                    ->middleware('throttle:api')
                    ->name('pipelines.set-default');
                Route::get('/preferences', [LeadController::class, 'preferences'])->name('preferences.show');
                Route::put('/settings', [LeadController::class, 'updateCrmSettings'])
                    ->middleware('throttle:api')
                    ->name('settings.update');
                Route::put('/preferences/preferred-pipeline', [LeadController::class, 'setPreferredPipeline'])
                    ->middleware('throttle:api')
                    ->name('preferences.preferred-pipeline');
                Route::get('/labels', [LeadController::class, 'labels'])->name('labels.index');
                Route::post('/labels', [LeadController::class, 'storeLabel'])
                    ->middleware('throttle:api')
                    ->name('labels.store');
                Route::patch('/labels/{label}', [LeadController::class, 'updateLabel'])
                    ->middleware('throttle:api')
                    ->name('labels.update');
                Route::post('/labels/{label}/delete', [LeadController::class, 'deleteLabel'])
                    ->middleware('throttle:api')
                    ->name('labels.delete');
                Route::post('/labels/reorder', [LeadController::class, 'reorderLabels'])
                    ->middleware('throttle:api')
                    ->name('labels.reorder');
                Route::get('/lead-fields', [LeadFieldController::class, 'index'])->name('lead-fields.index');
                Route::post('/lead-fields', [LeadFieldController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.store');
                Route::patch('/lead-fields/{leadField}', [LeadFieldController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.update');
                Route::post('/lead-fields/{leadField}/approve', [LeadFieldController::class, 'approve'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.approve');
                Route::post('/lead-fields/{leadField}/decline', [LeadFieldController::class, 'decline'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.decline');
                Route::post('/lead-fields/{leadField}/archive', [LeadFieldController::class, 'archive'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.archive');
                Route::post('/lead-fields/{leadField}/restore', [LeadFieldController::class, 'restore'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.restore');
                Route::delete('/lead-fields/{leadField}', [LeadFieldController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.destroy');
                Route::post('/lead-fields/reorder', [LeadFieldController::class, 'reorder'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.reorder');
                Route::get('/leads/{lead}', [LeadController::class, 'show'])->name('leads.show');
                Route::patch('/leads/{lead}', [LeadController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('leads.update');
                Route::post('/leads/company-groups', [LeadController::class, 'companyGroups'])
                    ->middleware('throttle:api')
                    ->name('leads.company-groups');
                Route::post('/leads/merge-by-company', [LeadController::class, 'mergeByCompany'])
                    ->middleware('throttle:api')
                    ->name('leads.merge-by-company');
                Route::patch('/leads/{lead}/merge', [LeadController::class, 'merge'])
                    ->middleware('throttle:api')
                    ->name('leads.merge');
                Route::post('/leads/{lead}/merge-preview', [LeadController::class, 'mergePreview'])
                    ->middleware('throttle:api')
                    ->name('leads.merge-preview');
                Route::post('/leads/{lead}/merge-from-create', [LeadController::class, 'mergeFromCreate'])
                    ->middleware('throttle:api')
                    ->name('leads.merge-from-create');
                Route::delete('/leads/{lead}', [LeadController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('leads.destroy');
                Route::post('/leads/{lead}/notes', [LeadController::class, 'storeNote'])
                    ->middleware('throttle:api-heavy')
                    ->name('leads.notes.store');
                Route::post('/leads/{lead}/activities', [LeadController::class, 'storeActivity'])
                    ->middleware('throttle:api-heavy')
                    ->name('leads.activities.store');
                Route::get('/emails/activity', [CrmEmailController::class, 'activity'])->name('emails.activity');
                Route::get('/emails/attachments/{attachment}', [CrmEmailController::class, 'downloadAttachment'])->name('emails.attachments.download');
                Route::get('/emails/gmail/labels', [CrmEmailController::class, 'listLabels'])->name('emails.gmail.labels.index');
                Route::post('/emails/gmail/labels', [CrmEmailController::class, 'createLabel'])
                    ->middleware('throttle:api')
                    ->name('emails.gmail.labels.store');
                Route::patch('/emails/gmail/labels/{label}', [CrmEmailController::class, 'updateLabel'])
                    ->middleware('throttle:api')
                    ->name('emails.gmail.labels.update');
                Route::delete('/emails/gmail/labels/{label}', [CrmEmailController::class, 'destroyLabel'])
                    ->middleware('throttle:api')
                    ->name('emails.gmail.labels.destroy');
                Route::get('/leads/{lead}/emails', [CrmEmailController::class, 'index'])->name('leads.emails.index');
                Route::get('/leads/{lead}/emails/threads/{thread}', [CrmEmailController::class, 'showThread'])->name('leads.emails.threads.show');
                Route::post('/leads/{lead}/emails/send', [CrmEmailController::class, 'send'])
                    ->middleware('throttle:api')
                    ->name('leads.emails.send');
                Route::post('/leads/{lead}/emails/threads/{thread}/reply', [CrmEmailController::class, 'reply'])
                    ->middleware('throttle:api')
                    ->name('leads.emails.reply');
                Route::patch('/leads/{lead}/emails/messages/{message}/read', [CrmEmailController::class, 'markRead'])->name('leads.emails.messages.read');
                Route::patch('/leads/{lead}/emails/messages/{message}/unread', [CrmEmailController::class, 'markUnread'])->name('leads.emails.messages.unread');
                Route::post('/leads/{lead}/emails/messages/{message}/move', [CrmEmailController::class, 'moveMessage'])
                    ->middleware('throttle:api')
                    ->name('leads.emails.messages.move');
                Route::post('/leads/{lead}/emails/messages/{message}/labels', [CrmEmailController::class, 'modifyLabels'])
                    ->middleware('throttle:api')
                    ->name('leads.emails.messages.labels');
                Route::delete('/leads/{lead}/emails/messages/{message}', [CrmEmailController::class, 'destroy'])->name('leads.emails.messages.destroy');
                Route::post('/leads/{lead}/emails/attachments', [CrmEmailController::class, 'uploadAttachment'])
                    ->middleware('throttle:api')
                    ->name('leads.emails.attachments.upload');
            });

            Route::prefix('email-accounts')->name('email-accounts.')->group(function (): void {
                Route::get('/', [EmailAccountController::class, 'index'])->name('index');
                Route::post('/', [EmailAccountController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('store');
                Route::get('/oauth/{provider}/authorize', [EmailAccountOAuthController::class, 'authorize'])
                    ->whereIn('provider', ['google', 'microsoft', 'zoho'])
                    ->middleware('throttle:api')
                    ->name('oauth.authorize');
                Route::get('/{account}', [EmailAccountController::class, 'show'])->name('show');
                Route::patch('/{account}', [EmailAccountController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('update');
                Route::delete('/{account}', [EmailAccountController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('destroy');
                Route::post('/{account}/test', [EmailAccountController::class, 'test'])
                    ->middleware('throttle:api')
                    ->name('test');
                Route::post('/{account}/refresh', [EmailAccountController::class, 'refresh'])
                    ->middleware('throttle:api')
                    ->name('refresh');
            });

            Route::prefix('locations')->name('locations.')->group(function (): void {
                Route::get('/', [CompanyLocationController::class, 'index'])->name('index');
                Route::post('/', [CompanyLocationController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('store');
                Route::get('/{location}', [CompanyLocationController::class, 'show'])->name('show');
                Route::patch('/{location}', [CompanyLocationController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('update');
                Route::delete('/{location}', [CompanyLocationController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('destroy');
            });

            Route::get('/dashboard/overview', DashboardOverviewController::class)
                ->name('dashboard.overview');

            Route::get('/tracking/health', TrackingHealthController::class)
                ->name('tracking.health');

            Route::get('/workforce/summary', WorkforceSummaryController::class)
                ->name('workforce.summary');

            Route::prefix('agents')->name('agents.')->group(function (): void {
                Route::get('/locations', [AgentLocationController::class, 'index'])->name('locations.index');
                Route::get('/{user}/location', [AgentLocationController::class, 'show'])->name('locations.show');
            });

            Route::prefix('territories')->name('territories.')->group(function (): void {
                Route::get('/', [TerritoryController::class, 'index'])->name('index');
                Route::get('/coverage-points', [TerritoryController::class, 'coveragePoints'])->name('coverage-points');
                Route::put('/{user}', [TerritoryController::class, 'upsert'])
                    ->middleware('throttle:api')
                    ->name('upsert');
                Route::delete('/{user}', [TerritoryController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('destroy');
            });

            Route::post('/sales-engine/assertion', [SalesEngineAssertionController::class, 'store'])
                ->middleware('throttle:api')
                ->name('sales-engine.assertion');
            Route::get('/sales-engine/access-requests/status', [SalesEngineAccessRequestController::class, 'status'])
                ->middleware('throttle:api')
                ->name('sales-engine.access-requests.status');
            Route::post('/sales-engine/access-requests', [SalesEngineAccessRequestController::class, 'store'])
                ->middleware('throttle:api')
                ->name('sales-engine.access-requests.store');
        });

    // Canonical agent endpoints.
    Route::prefix('agent')
        ->name('agent-api.')
        ->middleware('access.role:agent')
        ->group(function (): void {
            Route::post('/sales-engine/assertion', [SalesEngineAssertionController::class, 'store'])
                ->middleware('throttle:api')
                ->name('sales-engine.assertion');
            Route::get('/sales-engine/access-requests/status', [SalesEngineAccessRequestController::class, 'status'])
                ->middleware('throttle:api')
                ->name('sales-engine.access-requests.status');
            Route::post('/sales-engine/access-requests', [SalesEngineAccessRequestController::class, 'store'])
                ->middleware('throttle:api')
                ->name('sales-engine.access-requests.store');

            Route::prefix('projects')->name('projects.')->group(function (): void {
                Route::get('/', [ProjectController::class, 'agentIndex'])->name('index');
                Route::get('/{project}', [ProjectController::class, 'agentShow'])->name('show');
            });

            Route::prefix('tasks')->name('tasks.')->group(function (): void {
                Route::get('/', [TaskController::class, 'index'])->name('index');
                Route::get('/observer-candidates', [TaskController::class, 'observerCandidates'])->name('observer-candidates.index');
                Route::post('/self', [AgentTaskController::class, 'storeSelf'])
                    ->middleware('throttle:api')
                    ->name('self.store');
                Route::get('/{task}', [TaskController::class, 'show'])->name('show');
                Route::patch('/{task}', [TaskController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('update');
                Route::delete('/{task}', [TaskController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('destroy');
                Route::get('/{task}/route', [TaskTrackingController::class, 'route'])->name('route');
                Route::get('/{task}/comments', [TaskCommentController::class, 'index'])->name('comments.index');
                Route::post('/{task}/comments', [TaskCommentController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('comments.store');
                Route::post('/{task}/subtasks', [TaskSubtaskController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('subtasks.store');
                Route::patch('/{task}/subtasks/reorder', [TaskSubtaskController::class, 'reorder'])
                    ->middleware('throttle:api')
                    ->name('subtasks.reorder');
                Route::patch('/{task}/subtasks/{subtask}', [TaskSubtaskController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('subtasks.update');
                Route::patch('/{task}/subtasks/{subtask}/complete', [TaskSubtaskController::class, 'complete'])
                    ->middleware('throttle:api')
                    ->name('subtasks.complete');
                Route::delete('/{task}/subtasks/{subtask}', [TaskSubtaskController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('subtasks.destroy');
                Route::post('/{task}/start', [TaskTrackingController::class, 'start'])
                    ->middleware('throttle:api-heavy')
                    ->name('start');
                Route::post('/{task}/location', [TaskTrackingController::class, 'location'])
                    ->middleware('throttle:api-heavy')
                    ->name('location');
                Route::post('/{task}/complete', [TaskTrackingController::class, 'complete'])
                    ->middleware('throttle:api-heavy')
                    ->name('complete');
                Route::patch('/{task}/status', [TaskStatusController::class, 'update'])->name('status.update');
                Route::post('/{task}/proofs', [TaskProofController::class, 'store'])
                    ->middleware('throttle:api-heavy')
                    ->name('proofs.store');
            });

            Route::prefix('kpis')->name('kpis.')->group(function (): void {
                Route::get('/', [KpiController::class, 'index'])->name('index');
                Route::get('/{kpi}', [KpiController::class, 'show'])->name('show');
                Route::patch('/{kpi}/status', [KpiStatusController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('status.update');
            });

            Route::prefix('crm')->name('crm.')->group(function (): void {
                Route::get('/leads', [LeadController::class, 'index'])->name('leads.index');
                Route::get('/leads/check-duplicate', [LeadController::class, 'checkDuplicate'])->name('leads.check-duplicate');
                Route::get('/leads/duplicates', [LeadController::class, 'duplicates'])->name('leads.duplicates');
                Route::post('/leads/merge-duplicates', [LeadController::class, 'mergeDuplicates'])
                    ->middleware('throttle:api')
                    ->name('leads.merge-duplicates');
                Route::get('/leads/suggest', [LeadController::class, 'suggest'])->name('leads.suggest');
                Route::post('/leads', [LeadController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('leads.store');
                Route::post('/leads/import', [LeadController::class, 'import'])
                    ->middleware('throttle:api')
                    ->name('leads.import');
                Route::post('/leads/bulk-delete', [LeadController::class, 'bulkDestroy'])
                    ->middleware('throttle:api')
                    ->name('leads.bulk-destroy');
                Route::post('/leads/import/preview', [LeadController::class, 'importPreview'])
                    ->middleware('throttle:api')
                    ->name('leads.import.preview');
                Route::get('/leads/export', [LeadController::class, 'export'])
                    ->middleware('throttle:api')
                    ->name('leads.export');
                Route::get('/leads/pipeline', [LeadController::class, 'pipeline'])->name('leads.pipeline');
                Route::get('/leads/analytics', [LeadController::class, 'leadsAnalytics'])->name('leads.analytics');
                Route::get('/leads/trend', [LeadController::class, 'leadsTrend'])->name('leads.trend');
                Route::get('/leads/agent-uploads-overview', [LeadController::class, 'agentUploadsOverview'])->name('leads.agent-uploads-overview');
                Route::get('/pipelines', [LeadController::class, 'pipelines'])->name('pipelines.index');
                Route::get('/preferences', [LeadController::class, 'preferences'])->name('preferences.show');
                Route::put('/settings', [LeadController::class, 'updateCrmSettings'])
                    ->middleware('throttle:api')
                    ->name('settings.update');
                Route::put('/preferences/preferred-pipeline', [LeadController::class, 'setPreferredPipeline'])
                    ->middleware('throttle:api')
                    ->name('preferences.preferred-pipeline');
                Route::get('/labels', [LeadController::class, 'labels'])->name('labels.index');
                Route::get('/lead-fields', [LeadFieldController::class, 'index'])->name('lead-fields.index');
                Route::post('/lead-fields', [LeadFieldController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.store');
                Route::patch('/lead-fields/{leadField}', [LeadFieldController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.update');
                Route::post('/lead-fields/{leadField}/approve', [LeadFieldController::class, 'approve'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.approve');
                Route::post('/lead-fields/{leadField}/decline', [LeadFieldController::class, 'decline'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.decline');
                Route::post('/lead-fields/{leadField}/archive', [LeadFieldController::class, 'archive'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.archive');
                Route::post('/lead-fields/{leadField}/restore', [LeadFieldController::class, 'restore'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.restore');
                Route::delete('/lead-fields/{leadField}', [LeadFieldController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.destroy');
                Route::post('/lead-fields/reorder', [LeadFieldController::class, 'reorder'])
                    ->middleware('throttle:api')
                    ->name('lead-fields.reorder');
                Route::get('/leads/{lead}', [LeadController::class, 'show'])->name('leads.show');
                Route::patch('/leads/{lead}', [LeadController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('leads.update');
                Route::post('/leads/company-groups', [LeadController::class, 'companyGroups'])
                    ->middleware('throttle:api')
                    ->name('leads.company-groups');
                Route::post('/leads/merge-by-company', [LeadController::class, 'mergeByCompany'])
                    ->middleware('throttle:api')
                    ->name('leads.merge-by-company');
                Route::patch('/leads/{lead}/merge', [LeadController::class, 'merge'])
                    ->middleware('throttle:api')
                    ->name('leads.merge');
                Route::post('/leads/{lead}/merge-preview', [LeadController::class, 'mergePreview'])
                    ->middleware('throttle:api')
                    ->name('leads.merge-preview');
                Route::post('/leads/{lead}/merge-from-create', [LeadController::class, 'mergeFromCreate'])
                    ->middleware('throttle:api')
                    ->name('leads.merge-from-create');
                Route::delete('/leads/{lead}', [LeadController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('leads.destroy');
                Route::post('/leads/{lead}/notes', [LeadController::class, 'storeNote'])
                    ->middleware('throttle:api-heavy')
                    ->name('leads.notes.store');
                Route::post('/leads/{lead}/activities', [LeadController::class, 'storeActivity'])
                    ->middleware('throttle:api-heavy')
                    ->name('leads.activities.store');
                Route::get('/emails/activity', [CrmEmailController::class, 'activity'])->name('emails.activity');
                Route::get('/emails/attachments/{attachment}', [CrmEmailController::class, 'downloadAttachment'])->name('emails.attachments.download');
                Route::get('/emails/gmail/labels', [CrmEmailController::class, 'listLabels'])->name('emails.gmail.labels.index');
                Route::post('/emails/gmail/labels', [CrmEmailController::class, 'createLabel'])
                    ->middleware('throttle:api')
                    ->name('emails.gmail.labels.store');
                Route::patch('/emails/gmail/labels/{label}', [CrmEmailController::class, 'updateLabel'])
                    ->middleware('throttle:api')
                    ->name('emails.gmail.labels.update');
                Route::delete('/emails/gmail/labels/{label}', [CrmEmailController::class, 'destroyLabel'])
                    ->middleware('throttle:api')
                    ->name('emails.gmail.labels.destroy');
                Route::get('/leads/{lead}/emails', [CrmEmailController::class, 'index'])->name('leads.emails.index');
                Route::get('/leads/{lead}/emails/threads/{thread}', [CrmEmailController::class, 'showThread'])->name('leads.emails.threads.show');
                Route::post('/leads/{lead}/emails/send', [CrmEmailController::class, 'send'])
                    ->middleware('throttle:api')
                    ->name('leads.emails.send');
                Route::post('/leads/{lead}/emails/threads/{thread}/reply', [CrmEmailController::class, 'reply'])
                    ->middleware('throttle:api')
                    ->name('leads.emails.reply');
                Route::patch('/leads/{lead}/emails/messages/{message}/read', [CrmEmailController::class, 'markRead'])->name('leads.emails.messages.read');
                Route::patch('/leads/{lead}/emails/messages/{message}/unread', [CrmEmailController::class, 'markUnread'])->name('leads.emails.messages.unread');
                Route::post('/leads/{lead}/emails/messages/{message}/move', [CrmEmailController::class, 'moveMessage'])
                    ->middleware('throttle:api')
                    ->name('leads.emails.messages.move');
                Route::post('/leads/{lead}/emails/messages/{message}/labels', [CrmEmailController::class, 'modifyLabels'])
                    ->middleware('throttle:api')
                    ->name('leads.emails.messages.labels');
                Route::delete('/leads/{lead}/emails/messages/{message}', [CrmEmailController::class, 'destroy'])->name('leads.emails.messages.destroy');
                Route::post('/leads/{lead}/emails/attachments', [CrmEmailController::class, 'uploadAttachment'])
                    ->middleware('throttle:api')
                    ->name('leads.emails.attachments.upload');
            });

            Route::prefix('email-accounts')->name('email-accounts.')->group(function (): void {
                Route::get('/', [EmailAccountController::class, 'index'])->name('index');
                Route::post('/', [EmailAccountController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('store');
                Route::get('/oauth/{provider}/authorize', [EmailAccountOAuthController::class, 'authorize'])
                    ->whereIn('provider', ['google', 'microsoft', 'zoho'])
                    ->middleware('throttle:api')
                    ->name('oauth.authorize');
                Route::get('/{account}', [EmailAccountController::class, 'show'])->name('show');
                Route::patch('/{account}', [EmailAccountController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('update');
                Route::delete('/{account}', [EmailAccountController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('destroy');
                Route::post('/{account}/test', [EmailAccountController::class, 'test'])
                    ->middleware('throttle:api')
                    ->name('test');
                Route::post('/{account}/refresh', [EmailAccountController::class, 'refresh'])
                    ->middleware('throttle:api')
                    ->name('refresh');
            });

            Route::prefix('locations')->name('locations.')->group(function (): void {
                Route::get('/', [CompanyLocationController::class, 'index'])->name('index');
                Route::post('/', [CompanyLocationController::class, 'store'])
                    ->middleware('throttle:api')
                    ->name('store');
                Route::get('/{location}', [CompanyLocationController::class, 'show'])->name('show');
                Route::patch('/{location}', [CompanyLocationController::class, 'update'])
                    ->middleware('throttle:api')
                    ->name('update');
                Route::delete('/{location}', [CompanyLocationController::class, 'destroy'])
                    ->middleware('throttle:api')
                    ->name('destroy');
            });

            Route::prefix('attendance')->name('attendance.')->group(function (): void {
                Route::get('/today', [AttendanceAgentController::class, 'today'])->name('today');
                Route::post('/clock-in', [AttendanceAgentController::class, 'clockIn'])
                    ->middleware('throttle:api')
                    ->name('clock-in');
                Route::post('/clock-out', [AttendanceAgentController::class, 'clockOut'])
                    ->middleware('throttle:api')
                    ->name('clock-out');
                Route::get('/history', [AttendanceAgentController::class, 'history'])->name('history');
                Route::get('/stats', [AttendanceAgentController::class, 'stats'])->name('stats');
                Route::get('/payroll-summary', [AttendanceAgentController::class, 'payrollSummary'])
                    ->name('payroll-summary');
                Route::get('/map-snapshot', [AttendanceAgentController::class, 'mapSnapshot'])
                    ->name('map-snapshot');
            });

            Route::prefix('field-activity')->name('field-activity.')->group(function (): void {
                Route::get('/today', [FieldActivityAgentController::class, 'today'])->name('today');
                Route::get('/daily-summary', [FieldActivityAgentController::class, 'dailySummary'])
                    ->name('daily-summary');
                Route::get('/pending-review', [FieldActivityAgentController::class, 'pendingReview'])
                    ->name('pending-review');
                Route::get('/journeys', [FieldActivityAgentController::class, 'journeys'])
                    ->name('journeys.index');
                Route::get('/journeys/{session}', [FieldActivityAgentController::class, 'showJourney'])
                    ->name('journeys.show');
                Route::post('/sessions/{session}/points', [FieldActivityAgentController::class, 'recordPoints'])
                    ->middleware('throttle:api-heavy')
                    ->name('sessions.points');
                Route::get('/sessions/{session}/stops', [FieldActivityAgentController::class, 'stops'])
                    ->name('sessions.stops');
                Route::post('/stops/{stop}/classify', [FieldActivityAgentController::class, 'classifyStop'])
                    ->middleware('throttle:api')
                    ->name('stops.classify');
            });

            Route::get('/dashboard/overview', DashboardOverviewController::class)
                ->name('dashboard.overview');

            Route::get('/workforce/summary', WorkforceSummaryController::class)
                ->name('workforce.summary');

            Route::post('/presence/heartbeat', [AgentPresenceController::class, 'heartbeat'])
                ->middleware('throttle:api-heavy')
                ->name('presence.heartbeat');

            Route::prefix('agents')->name('agents.')->group(function (): void {
                Route::get('/locations', [AgentLocationController::class, 'index'])->name('locations.index');
                Route::get('/{user}/location', [AgentLocationController::class, 'show'])->name('locations.show');
            });

            Route::get('/territory', [TerritoryController::class, 'agentShow'])->name('territory.show');
        });

    Route::prefix('tasks')->name('tasks.')->group(function (): void {
        Route::get('/', [TaskController::class, 'index'])->name('index');
        Route::get('/assignees', [TaskController::class, 'assignees'])->name('assignees.index');
                Route::get('/observer-candidates', [TaskController::class, 'observerCandidates'])->name('observer-candidates.index');
        Route::post('/', [TaskController::class, 'store'])
            ->middleware('throttle:api')
            ->name('store');
        Route::get('/reassignments/inbox', [TaskAssignmentController::class, 'inbox'])->name('reassignments.inbox');
        Route::post('/reassignments/{reassignment}/accept', [TaskAssignmentController::class, 'accept'])
            ->name('reassignments.accept');
        Route::post('/reassignments/{reassignment}/reject', [TaskAssignmentController::class, 'reject'])
            ->name('reassignments.reject');
        Route::get('/{task}', [TaskController::class, 'show'])->name('show');
        Route::patch('/{task}', [TaskController::class, 'update'])
            ->middleware('throttle:api')
            ->name('update');
        Route::delete('/{task}', [TaskController::class, 'destroy'])
            ->middleware('throttle:api')
            ->name('destroy');
        Route::get('/{task}/route', [TaskTrackingController::class, 'route'])->name('route');
        Route::get('/{task}/comments', [TaskCommentController::class, 'index'])->name('comments.index');
        Route::post('/{task}/comments', [TaskCommentController::class, 'store'])
            ->middleware('throttle:api')
            ->name('comments.store');
        Route::post('/{task}/subtasks', [TaskSubtaskController::class, 'store'])
            ->middleware('throttle:api')
            ->name('subtasks.store');
        Route::patch('/{task}/subtasks/reorder', [TaskSubtaskController::class, 'reorder'])
            ->middleware('throttle:api')
            ->name('subtasks.reorder');
        Route::patch('/{task}/subtasks/{subtask}', [TaskSubtaskController::class, 'update'])
            ->middleware('throttle:api')
            ->name('subtasks.update');
        Route::patch('/{task}/subtasks/{subtask}/complete', [TaskSubtaskController::class, 'complete'])
            ->middleware('throttle:api')
            ->name('subtasks.complete');
        Route::delete('/{task}/subtasks/{subtask}', [TaskSubtaskController::class, 'destroy'])
            ->middleware('throttle:api')
            ->name('subtasks.destroy');
        Route::post('/{task}/start', [TaskTrackingController::class, 'start'])
            ->middleware('throttle:api-heavy')
            ->name('start');
        Route::post('/{task}/location', [TaskTrackingController::class, 'location'])
            ->middleware('throttle:api-heavy')
            ->name('location');
        Route::post('/{task}/complete', [TaskTrackingController::class, 'complete'])
            ->middleware('throttle:api-heavy')
            ->name('complete');
        Route::patch('/{task}/assign', [TaskAssignmentController::class, 'update'])->name('assign');
        Route::patch('/{task}/status', [TaskStatusController::class, 'update'])->name('status.update');
        Route::post('/{task}/proofs', [TaskProofController::class, 'store'])
            ->middleware('throttle:api-heavy')
            ->name('proofs.store');
        Route::get('/{task}/proofs/{proof}', [TaskProofController::class, 'show'])
            ->name('proofs.show');
        Route::post('/{task}/proofs/{proof}', [TaskProofController::class, 'replace'])
            ->middleware('throttle:api-heavy')
            ->name('proofs.replace');
    });

    Route::prefix('kpis')->name('kpis.')->group(function (): void {
        Route::get('/', [KpiController::class, 'index'])->name('index');
        Route::post('/', [KpiController::class, 'store'])
            ->middleware('throttle:api')
            ->name('store');
        Route::get('/{kpi}', [KpiController::class, 'show'])->name('show');
        Route::patch('/{kpi}', [KpiController::class, 'update'])
            ->middleware('throttle:api')
            ->name('update');
        Route::delete('/{kpi}', [KpiController::class, 'destroy'])
            ->middleware('throttle:api')
            ->name('destroy');
        Route::patch('/{kpi}/status', [KpiStatusController::class, 'update'])
            ->middleware('throttle:api')
            ->name('status.update');
    });

    Route::prefix('agent/tasks')->name('agent.tasks.')->group(function (): void {
        Route::post('/self', [AgentTaskController::class, 'storeSelf'])
            ->middleware('access.role:agent')
            ->middleware('throttle:api')
            ->name('self.store');
    });

    Route::prefix('agent/planning')->name('agent.planning.')->group(function (): void {
        Route::post('/accept', [AgentPlanningController::class, 'accept'])
            ->middleware('access.role:agent')
            ->middleware('throttle:api')
            ->name('accept');
    });

    Route::prefix('projects')->name('projects.')->group(function (): void {
        Route::get('/', [ProjectController::class, 'index'])->name('index');
        Route::post('/', [ProjectController::class, 'store'])
            ->middleware('throttle:api')
            ->name('store');
        Route::get('/{project}', [ProjectController::class, 'show'])->name('show');
        Route::patch('/{project}', [ProjectController::class, 'update'])
            ->middleware('throttle:api')
            ->name('update');
    });

    Route::prefix('payroll')->name('payroll.')->group(function (): void {
        Route::get('/', [PayrollController::class, 'index'])->name('index');
        Route::get('/overview', [PayrollController::class, 'overview'])->name('overview');
        Route::get('/export', [PayrollController::class, 'export'])
            ->middleware('access.role:management')
            ->name('export');
        Route::get('/agents', [PayrollController::class, 'agents'])->name('agents.index');
        Route::get('/agents/{user}', [PayrollController::class, 'agentProfile'])->name('agents.show');
        Route::patch('/agents/{user}', [PayrollController::class, 'updateAgentPayroll'])
            ->middleware(['access.role:management', 'throttle:api'])
            ->name('agents.update');
        Route::patch('/agents/{user}/approval', [PayrollController::class, 'approveAgentPayroll'])
            ->middleware(['access.role:management', 'throttle:api'])
            ->name('agents.approval');
        Route::post('/', [PayrollController::class, 'store'])
            ->middleware('throttle:api')
            ->name('store');
        Route::put('/{payrollSetting}', [PayrollController::class, 'update'])
            ->middleware('throttle:api')
            ->name('update');
    });

    Route::prefix('attendance')->name('attendance.')->group(function (): void {
        Route::get('/settings', [AttendanceSettingsController::class, 'show'])
            ->middleware('access.role:management')
            ->name('settings.show');
        Route::put('/settings', [AttendanceSettingsController::class, 'update'])
            ->middleware(['access.role:management', 'throttle:api'])
            ->name('settings.update');
        Route::get('/metrics', [AttendanceManagementController::class, 'metrics'])
            ->middleware('access.role:management')
            ->name('metrics');
        Route::get('/records', [AttendanceManagementController::class, 'index'])
            ->middleware('access.role:management')
            ->name('records.index');
        Route::get('/agents/{agent}/history', [AttendanceManagementController::class, 'agentHistory'])
            ->middleware('access.role:management')
            ->name('agents.history');
        Route::get('/payroll-summaries', [AttendanceManagementController::class, 'payrollSummaries'])
            ->middleware('access.role:management')
            ->name('payroll-summaries.index');
        Route::post('/payroll-summaries/generate', [AttendanceManagementController::class, 'generatePayroll'])
            ->middleware(['access.role:management', 'throttle:api'])
            ->name('payroll-summaries.generate');
        Route::get('/map-snapshots', [AttendanceManagementController::class, 'mapSnapshots'])
            ->middleware('access.role:management')
            ->name('map-snapshots');

        Route::get('/today', [AttendanceAgentController::class, 'today'])
            ->middleware('access.role:agent')
            ->name('today');
        Route::post('/clock-in', [AttendanceAgentController::class, 'clockIn'])
            ->middleware(['access.role:agent', 'throttle:api'])
            ->name('clock-in');
        Route::post('/clock-out', [AttendanceAgentController::class, 'clockOut'])
            ->middleware(['access.role:agent', 'throttle:api'])
            ->name('clock-out');
        Route::get('/history', [AttendanceAgentController::class, 'history'])
            ->middleware('access.role:agent')
            ->name('history');
        Route::get('/stats', [AttendanceAgentController::class, 'stats'])
            ->middleware('access.role:agent')
            ->name('stats');
        Route::get('/payroll-summary', [AttendanceAgentController::class, 'payrollSummary'])
            ->middleware('access.role:agent')
            ->name('payroll-summary');
        Route::get('/map-snapshot', [AttendanceAgentController::class, 'mapSnapshot'])
            ->middleware('access.role:agent')
            ->name('map-snapshot');
    });

    Route::prefix('field-activity')->name('field-activity.')->group(function (): void {
        Route::get('/settings', [FieldActivityManagementController::class, 'settings'])
            ->middleware('access.role:management')
            ->name('settings.show');
        Route::put('/settings', [FieldActivityManagementController::class, 'updateSettings'])
            ->middleware(['access.role:management', 'throttle:api'])
            ->name('settings.update');
        Route::get('/analytics', [FieldActivityManagementController::class, 'analytics'])
            ->middleware('access.role:management')
            ->name('analytics');
        Route::post('/alerts/scan', [FieldActivityManagementController::class, 'runAlerts'])
            ->middleware(['access.role:management', 'throttle:api'])
            ->name('alerts.scan');
        Route::get('/agents/{agent}/journeys', [FieldActivityManagementController::class, 'agentJourneys'])
            ->middleware('access.role:management')
            ->name('agents.journeys');
        Route::get('/journeys/{session}', [FieldActivityManagementController::class, 'showJourney'])
            ->middleware('access.role:management')
            ->name('journeys.show');
        Route::get('/live', [FieldActivityManagementController::class, 'live'])
            ->middleware('access.role:management')
            ->name('live');

        Route::get('/today', [FieldActivityAgentController::class, 'today'])
            ->middleware('access.role:agent')
            ->name('today');
        Route::get('/daily-summary', [FieldActivityAgentController::class, 'dailySummary'])
            ->middleware('access.role:agent')
            ->name('daily-summary');
        Route::get('/pending-review', [FieldActivityAgentController::class, 'pendingReview'])
            ->middleware('access.role:agent')
            ->name('pending-review');
        Route::get('/journeys', [FieldActivityAgentController::class, 'journeys'])
            ->middleware('access.role:agent')
            ->name('journeys.index');
        Route::post('/sessions/{session}/points', [FieldActivityAgentController::class, 'recordPoints'])
            ->middleware(['access.role:agent', 'throttle:api-heavy'])
            ->name('sessions.points');
        Route::get('/sessions/{session}/stops', [FieldActivityAgentController::class, 'stops'])
            ->middleware('access.role:agent')
            ->name('sessions.stops');
        Route::post('/stops/{stop}/classify', [FieldActivityAgentController::class, 'classifyStop'])
            ->middleware(['access.role:agent', 'throttle:api'])
            ->name('stops.classify');
    });

    Route::prefix('internal-users')->name('internal-users.')->group(function (): void {
        Route::get('/zones', [CompanyZoneController::class, 'index'])
            ->middleware('throttle:api')
            ->name('zones.index');
        Route::post('/zones', [CompanyZoneController::class, 'store'])
            ->middleware('throttle:api')
            ->name('zones.store');
        Route::patch('/zones/{zone}', [CompanyZoneController::class, 'update'])
            ->middleware('throttle:api')
            ->name('zones.update');
        Route::delete('/zones/{zone}', [CompanyZoneController::class, 'destroy'])
            ->middleware('throttle:api')
            ->name('zones.destroy');

        Route::get('/', [InternalUserController::class, 'index'])
            ->middleware('throttle:api')
            ->name('index');

        Route::get('/onboarding-status', [InternalUserController::class, 'onboardingStatus'])
            ->middleware('throttle:api')
            ->name('onboarding-status');

        // Owners, admins and supervisors selectable as an agent's supervisor.
        Route::get('/supervisor-candidates', [InternalUserController::class, 'supervisorCandidates'])
            ->middleware('throttle:api')
            ->name('supervisor-candidates');

        Route::get('/audit-logs', [InternalUserController::class, 'auditLogs'])
            ->middleware('throttle:api')
            ->name('audit-logs');

        Route::post('/', [InternalUserController::class, 'store'])
            ->middleware('throttle:api')
            ->name('store');

        Route::post('/{user}/invite', [InternalUserController::class, 'resendInvite'])
            ->middleware('throttle:api')
            ->name('invite');

        Route::patch('/{user}', [InternalUserController::class, 'update'])
            ->middleware('throttle:api')
            ->name('update');

        Route::patch('/{user}/supervisor', [InternalUserController::class, 'assignSupervisor'])
            ->middleware('throttle:api')
            ->name('supervisor.assign');

        Route::post('/{user}/suspend', [InternalUserController::class, 'suspend'])
            ->middleware('throttle:api')
            ->name('suspend');

        Route::post('/{user}/reactivate', [InternalUserController::class, 'reactivate'])
            ->middleware('throttle:api')
            ->name('reactivate');

        Route::delete('/{user}', [InternalUserController::class, 'destroy'])
            ->middleware('throttle:api')
            ->name('destroy');
    });

    Route::prefix('crm')->name('crm.')->group(function (): void {
        Route::get('/leads', [LeadController::class, 'index'])->name('leads.index');
        Route::get('/assignees', [LeadController::class, 'assignees'])->name('assignees.index');
        Route::get('/leads/check-duplicate', [LeadController::class, 'checkDuplicate'])->name('leads.check-duplicate');
        Route::get('/leads/duplicates', [LeadController::class, 'duplicates'])->name('leads.duplicates');
        Route::post('/leads/merge-duplicates', [LeadController::class, 'mergeDuplicates'])
            ->middleware('throttle:api')
            ->name('leads.merge-duplicates');
        Route::get('/leads/suggest', [LeadController::class, 'suggest'])->name('leads.suggest');
        Route::post('/leads', [LeadController::class, 'store'])
            ->middleware('throttle:api')
            ->name('leads.store');
        Route::post('/leads/import', [LeadController::class, 'import'])
            ->middleware('throttle:api')
            ->name('leads.import');
        Route::post('/leads/bulk-delete', [LeadController::class, 'bulkDestroy'])
            ->middleware('throttle:api')
            ->name('leads.bulk-destroy');
        Route::post('/leads/import/preview', [LeadController::class, 'importPreview'])
            ->middleware('throttle:api')
            ->name('leads.import.preview');
        Route::get('/leads/export', [LeadController::class, 'export'])
            ->middleware('throttle:api')
            ->name('leads.export');
        Route::get('/leads/pipeline', [LeadController::class, 'pipeline'])->name('leads.pipeline');
        Route::get('/leads/analytics', [LeadController::class, 'leadsAnalytics'])->name('leads.analytics');
        Route::get('/leads/trend', [LeadController::class, 'leadsTrend'])->name('leads.trend');
        Route::get('/leads/agent-uploads-overview', [LeadController::class, 'agentUploadsOverview'])->name('leads.agent-uploads-overview');
        Route::get('/pipelines', [LeadController::class, 'pipelines'])->name('pipelines.index');
        Route::post('/pipelines', [LeadController::class, 'storePipeline'])
            ->middleware('throttle:api')
            ->name('pipelines.store');
        Route::patch('/pipelines/{pipeline}', [LeadController::class, 'updatePipeline'])
            ->middleware('throttle:api')
            ->name('pipelines.update');
        Route::post('/pipelines/{pipeline}/delete', [LeadController::class, 'deletePipeline'])
            ->middleware(['access.role:management', 'throttle:api'])
            ->name('pipelines.delete');
        Route::post('/pipelines/{pipeline}/set-default', [LeadController::class, 'setCompanyDefaultPipeline'])
            ->middleware(['access.role:management', 'throttle:api'])
            ->name('pipelines.set-default');
        Route::get('/preferences', [LeadController::class, 'preferences'])->name('preferences.show');
        Route::put('/settings', [LeadController::class, 'updateCrmSettings'])
            ->middleware('throttle:api')
            ->name('settings.update');
        Route::put('/preferences/preferred-pipeline', [LeadController::class, 'setPreferredPipeline'])
            ->middleware('throttle:api')
            ->name('preferences.preferred-pipeline');
        Route::get('/labels', [LeadController::class, 'labels'])->name('labels.index');
        Route::post('/labels', [LeadController::class, 'storeLabel'])
            ->middleware('throttle:api')
            ->name('labels.store');
        Route::patch('/labels/{label}', [LeadController::class, 'updateLabel'])
            ->middleware('throttle:api')
            ->name('labels.update');
        Route::post('/labels/{label}/delete', [LeadController::class, 'deleteLabel'])
            ->middleware(['access.role:management', 'throttle:api'])
            ->name('labels.delete');
        Route::post('/labels/reorder', [LeadController::class, 'reorderLabels'])
            ->middleware('throttle:api')
            ->name('labels.reorder');
        Route::get('/lead-fields', [LeadFieldController::class, 'index'])->name('lead-fields.index');
        Route::post('/lead-fields', [LeadFieldController::class, 'store'])
            ->middleware('throttle:api')
            ->name('lead-fields.store');
        Route::patch('/lead-fields/{leadField}', [LeadFieldController::class, 'update'])
            ->middleware('throttle:api')
            ->name('lead-fields.update');
        Route::post('/lead-fields/{leadField}/approve', [LeadFieldController::class, 'approve'])
            ->middleware('throttle:api')
            ->name('lead-fields.approve');
        Route::post('/lead-fields/{leadField}/decline', [LeadFieldController::class, 'decline'])
            ->middleware('throttle:api')
            ->name('lead-fields.decline');
        Route::post('/lead-fields/{leadField}/archive', [LeadFieldController::class, 'archive'])
            ->middleware('throttle:api')
            ->name('lead-fields.archive');
        Route::post('/lead-fields/{leadField}/restore', [LeadFieldController::class, 'restore'])
            ->middleware('throttle:api')
            ->name('lead-fields.restore');
        Route::delete('/lead-fields/{leadField}', [LeadFieldController::class, 'destroy'])
            ->middleware('throttle:api')
            ->name('lead-fields.destroy');
        Route::post('/lead-fields/reorder', [LeadFieldController::class, 'reorder'])
            ->middleware('throttle:api')
            ->name('lead-fields.reorder');
        Route::get('/leads/{lead}', [LeadController::class, 'show'])->name('leads.show');
        Route::patch('/leads/{lead}', [LeadController::class, 'update'])
            ->middleware('throttle:api')
            ->name('leads.update');
        Route::post('/leads/company-groups', [LeadController::class, 'companyGroups'])
            ->middleware('throttle:api')
            ->name('leads.company-groups');
        Route::post('/leads/merge-by-company', [LeadController::class, 'mergeByCompany'])
            ->middleware('throttle:api')
            ->name('leads.merge-by-company');
        Route::patch('/leads/{lead}/merge', [LeadController::class, 'merge'])
            ->middleware('throttle:api')
            ->name('leads.merge');
        Route::post('/leads/{lead}/merge-preview', [LeadController::class, 'mergePreview'])
            ->middleware('throttle:api')
            ->name('leads.merge-preview');
        Route::post('/leads/{lead}/merge-from-create', [LeadController::class, 'mergeFromCreate'])
            ->middleware('throttle:api')
            ->name('leads.merge-from-create');
        Route::delete('/leads/{lead}', [LeadController::class, 'destroy'])
            ->middleware('throttle:api')
            ->name('leads.destroy');
        Route::post('/leads/{lead}/notes', [LeadController::class, 'storeNote'])
            ->middleware('throttle:api-heavy')
            ->name('leads.notes.store');
        Route::post('/leads/{lead}/activities', [LeadController::class, 'storeActivity'])
            ->middleware('throttle:api-heavy')
            ->name('leads.activities.store');
        Route::get('/emails/activity', [CrmEmailController::class, 'activity'])->name('emails.activity');
        Route::get('/emails/attachments/{attachment}', [CrmEmailController::class, 'downloadAttachment'])->name('emails.attachments.download');
        Route::get('/emails/gmail/labels', [CrmEmailController::class, 'listLabels'])->name('emails.gmail.labels.index');
        Route::post('/emails/gmail/labels', [CrmEmailController::class, 'createLabel'])
            ->middleware('throttle:api')
            ->name('emails.gmail.labels.store');
        Route::patch('/emails/gmail/labels/{label}', [CrmEmailController::class, 'updateLabel'])
            ->middleware('throttle:api')
            ->name('emails.gmail.labels.update');
        Route::delete('/emails/gmail/labels/{label}', [CrmEmailController::class, 'destroyLabel'])
            ->middleware('throttle:api')
            ->name('emails.gmail.labels.destroy');
        Route::get('/leads/{lead}/emails', [CrmEmailController::class, 'index'])->name('leads.emails.index');
        Route::get('/leads/{lead}/emails/threads/{thread}', [CrmEmailController::class, 'showThread'])->name('leads.emails.threads.show');
        Route::post('/leads/{lead}/emails/send', [CrmEmailController::class, 'send'])
            ->middleware('throttle:api')
            ->name('leads.emails.send');
        Route::post('/leads/{lead}/emails/threads/{thread}/reply', [CrmEmailController::class, 'reply'])
            ->middleware('throttle:api')
            ->name('leads.emails.reply');
        Route::patch('/leads/{lead}/emails/messages/{message}/read', [CrmEmailController::class, 'markRead'])->name('leads.emails.messages.read');
        Route::patch('/leads/{lead}/emails/messages/{message}/unread', [CrmEmailController::class, 'markUnread'])->name('leads.emails.messages.unread');
        Route::post('/leads/{lead}/emails/messages/{message}/move', [CrmEmailController::class, 'moveMessage'])
            ->middleware('throttle:api')
            ->name('leads.emails.messages.move');
        Route::post('/leads/{lead}/emails/messages/{message}/labels', [CrmEmailController::class, 'modifyLabels'])
            ->middleware('throttle:api')
            ->name('leads.emails.messages.labels');
        Route::delete('/leads/{lead}/emails/messages/{message}', [CrmEmailController::class, 'destroy'])->name('leads.emails.messages.destroy');
        Route::post('/leads/{lead}/emails/attachments', [CrmEmailController::class, 'uploadAttachment'])
            ->middleware('throttle:api')
            ->name('leads.emails.attachments.upload');
    });

    Route::prefix('email-accounts')->name('email-accounts.')->group(function (): void {
        Route::get('/', [EmailAccountController::class, 'index'])->name('index');
        Route::post('/', [EmailAccountController::class, 'store'])
            ->middleware('throttle:api')
            ->name('store');
        Route::get('/oauth/{provider}/authorize', [EmailAccountOAuthController::class, 'authorize'])
            ->whereIn('provider', ['google', 'microsoft', 'zoho'])
            ->middleware('throttle:api')
            ->name('oauth.authorize');
        Route::get('/{account}', [EmailAccountController::class, 'show'])->name('show');
        Route::patch('/{account}', [EmailAccountController::class, 'update'])
            ->middleware('throttle:api')
            ->name('update');
        Route::delete('/{account}', [EmailAccountController::class, 'destroy'])
            ->middleware('throttle:api')
            ->name('destroy');
        Route::post('/{account}/test', [EmailAccountController::class, 'test'])
            ->middleware('throttle:api')
            ->name('test');
        Route::post('/{account}/refresh', [EmailAccountController::class, 'refresh'])
            ->middleware('throttle:api')
            ->name('refresh');
    });

    Route::get('/dashboard/overview', DashboardOverviewController::class)
        ->name('dashboard.overview');

    Route::get('/workforce/summary', WorkforceSummaryController::class)
        ->name('workforce.summary');

    Route::prefix('agents')->name('agents.')->group(function (): void {
        Route::get('/locations', [AgentLocationController::class, 'index'])->name('locations.index');
        Route::get('/{user}/location', [AgentLocationController::class, 'show'])->name('locations.show');
    });
});
