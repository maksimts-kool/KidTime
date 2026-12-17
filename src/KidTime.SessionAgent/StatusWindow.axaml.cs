using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Runtime.CompilerServices;
using System.Text;
using Avalonia;
using Avalonia.Automation;
using Avalonia.Controls;
using Avalonia.Controls.Primitives;
using Avalonia.Input;
using Avalonia.Interactivity;
using Avalonia.Media;
using Avalonia.Threading;
using KidTime.Domain.Contracts;
using KidTime.Domain.Localization;
using KidTime.Domain.Rules;
using KidTime.Ui;

namespace KidTime.SessionAgent;

public partial class StatusWindow : Window
{
    private readonly Func<ParentRemovalRequest, CancellationToken, Task<DeviceRemovalResult>> _removeKidTime;
    private readonly Func<TimeExtensionSubmission, CancellationToken, Task<TimeExtensionSubmissionResult>> _requestExtraTime;
    private readonly ObservableCollection<ApplicationCardViewModel> _applications = [];
    private readonly ObservableCollection<FilterCategoryViewModel> _filterCategories = [];
    private readonly ObservableCollection<FilterSiteGroupViewModel> _filterSiteGroups = [];
    private readonly Button[] _tabButtons;
    private string? _lastRenderedSignature;
    private string _selectedTab = "Today";
    private bool _allowClose;
    private bool _removalDialogOpen;

    // The PC's own offer, which is what the Today card acts on. Application offers ride on their
    // cards instead. The service decides all of them; the window only shows what it was told.
    private TimeExtensionOffer? _extraTimeOffer;
    private string? _lastExtraTimeSignature;
    private bool _extraTimeRequestInFlight;
    private bool _extraTimeDialogOpen;

    // At most one dialog is up at a time; its answer is what the awaiting caller is waiting on.
    private Grid? _activeOverlay;
    private TaskCompletionSource<bool>? _overlayResult;

    private static AgentStrings Text => AgentUi.Text;

    /// <summary>
    /// For the XAML previewer and the runtime loader, which can only construct a window with no
    /// arguments. It talks to nothing: both actions answer as the service does when it is silent.
    /// The agent itself always uses the constructor below.
    /// </summary>
    public StatusWindow()
        : this(
            (_, _) => Task.FromResult(new DeviceRemovalResult(false, Text.RemovalServiceSilent)),
            (_, _) => Task.FromResult(new TimeExtensionSubmissionResult(false, Text.ExtraTimeNotPossible)))
    {
    }

    public StatusWindow(
        Func<ParentRemovalRequest, CancellationToken, Task<DeviceRemovalResult>> removeKidTime,
        Func<TimeExtensionSubmission, CancellationToken, Task<TimeExtensionSubmissionResult>> requestExtraTime)
    {
        _removeKidTime = removeKidTime;
        _requestExtraTime = requestExtraTime;
        InitializeComponent();

        ApplicationsItems.ItemsSource = _applications;
        FilterCategoryItems.ItemsSource = _filterCategories;
        FilterSiteGroupItems.ItemsSource = _filterSiteGroups;

        _tabButtons = [TodayTabButton, AppsTabButton, InternetTabButton, StatusTabButton, AboutTabButton];
        foreach (var button in _tabButtons) button.Click += TabButton_Click;

        // The slider's range comes from the policy the service checks against, so it cannot
        // offer a stop that would be refused. Minimum and Maximum are set before Value so the
        // starting value is never coerced into a range that has not been declared yet.
        ExtraTimeSlider.Minimum = TimeExtensionPolicy.MinimumRequestMinutes;
        ExtraTimeSlider.Maximum = TimeExtensionPolicy.MaximumRequestMinutes;
        ExtraTimeSlider.TickFrequency = TimeExtensionPolicy.RequestStepMinutes;
        ExtraTimeSlider.Value = TimeExtensionPolicy.DefaultRequestMinutes;
        ExtraTimeSlider.PropertyChanged += OnExtraTimeSliderChanged;

        ExtraTimeAskButton.Click += ExtraTimeButton_Click;
        ExtraTimeCancelButton.Click += (_, _) => CloseOverlay(false);
        ExtraTimeSubmitButton.Click += (_, _) => CloseOverlay(true);
        RemoveKidTimeButton.Click += RemoveKidTimeButton_Click;
        RemoveCancelButton.Click += (_, _) => CloseOverlay(false);
        RemoveSubmitButton.Click += (_, _) => CloseOverlay(true);
        // The buttons live in a data template, which cannot name a handler, so their clicks are
        // caught as they bubble up to the list.
        ApplicationsItems.AddHandler(Button.ClickEvent, ApplicationExtraTimeButton_Click);

        ApplyLanguage();
        SelectTab("Today");
        Closing += WindowClosing;
        KeyDown += OnWindowKeyDown;
    }

    /// <summary>
    /// Writes every fixed label in the current language. This runs at construction and again
    /// whenever the parent switches the language, and the next status render repaints the live
    /// values.
    /// </summary>
    public void ApplyLanguage()
    {
        var text = Text;
        TodayTabText.Text = text.TabToday;
        AppsTabText.Text = text.TabApps;
        InternetTabText.Text = text.TabInternet;
        StatusTabText.Text = text.TabConnection;
        AboutTabText.Text = text.TabAbout;
        DailyScreenTimeTitle.Text = text.DailyScreenTime;
        WeeklyScheduleCaption.Text = text.WeeklyScheduleCaption.ToUpper(text.Culture);
        EmptyAppsTitle.Text = text.NoAppLimitsTitle;
        EmptyAppsDetail.Text = text.NoAppLimitsDetail;
        ServerCaptionText.Text = text.ServerCaption.ToUpper(text.Culture);
        SyncCaptionText.Text = text.SyncCaption.ToUpper(text.Culture);
        ProfileCaptionText.Text = text.ProfileCaption.ToUpper(text.Culture);
        VersionText.Text = text.VersionWithNumber(SessionLogger.Version);
        UpdateChannelText.Text = text.UpdatesInBackground;
        FilterCategoriesTitle.Text = text.WebFilterAlwaysBlocked;
        FilterSiteGroupsTitle.Text = text.WebFilterSiteGroups;
        FilterExplainTitle.Text = text.WebFilterExplainTitle;
        FilterExplainDetail.Text = text.WebFilterExplainDetail;
        PrivacySeesTitle.Text = text.WhatKidTimeSees;
        PrivacySeesDetail.Text = text.WhatKidTimeSeesDetail;
        PrivacyNeverSeesTitle.Text = text.WhatKidTimeNeverSees;
        PrivacyNeverSeesDetail.Text = text.WhatKidTimeNeverSeesDetail;
        RemoveCardTitle.Text = text.RemoveCardTitle;
        RemoveCardDetail.Text = text.RemoveCardDetail;
        RemoveKidTimeButton.Content = text.RemoveButton;
        ExtraTimeTitleText.Text = text.ExtraTimeCardTitle;
        ExtraTimeAskButton.Content = text.ExtraTimeAskButton;

        // The dialogs are written here too: one can be open while the language changes.
        ExtraTimeDialogTitle.Text = text.ExtraTimeCardTitle;
        ExtraTimeDialogHint.Text = text.ExtraTimeChooseHowMuch;
        ExtraTimeSubmitButton.Content = text.ExtraTimeAskButton;
        ExtraTimeCancelButton.Content = text.Cancel;
        AutomationProperties.SetName(ExtraTimeSlider, text.ExtraTimeChooseHowMuch);
        UpdateAmountText();
        RemoveDialogTitleText.Text = text.RemoveDialogTitle;
        RemoveDialogIntroText.Text = text.RemoveDialogIntro;
        EmailLabel.Text = text.ParentEmail;
        PasswordLabel.Text = text.ParentPassword;
        RemoveSubmitButton.Content = text.VerifyAndRemove;
        RemoveCancelButton.Content = text.Cancel;
        AutomationProperties.SetName(EmailBox, text.ParentEmail);
        AutomationProperties.SetName(PasswordBox, text.ParentPassword);

        // The card's live wording comes from the next offer, so force it to be redrawn.
        _lastExtraTimeSignature = null;
        SelectTab(_selectedTab);

        if (_lastRenderedSignature is not null) return;
        // Nothing has been rendered yet, so the placeholders are still on screen.
        HeadlineSubtitle.Text = text.HeadlineConnecting;
        OverallBadge.Set(Tone.Slate, text.BadgeConnecting);
        RailStatusPill.Set(Tone.Slate, text.BadgeConnecting);
        RemainingText.Text = "--";
        RemainingCaption.Text = text.LoadingTime;
        DailyUsageText.Text = text.WaitingForService;
        ScheduleHeadline.Text = text.LoadingSchedule;
        ScheduleDetail.Text = text.SchedulePlaceholder;
        ServerStatusText.Text = text.BadgeConnecting;
        ServerDetailText.Text = text.NoContactYet;
        SyncStatusText.Text = text.Waiting;
        SyncDetailText.Text = text.CachedRulesActive;
        ProfileStatusText.Text = text.TrayLoading;
        ProfileDetailText.Text = text.RuleRevisionPlaceholder;
        UpdatedText.Text = text.WaitingForLiveStatus;
        AppsCountPill.Set(Tone.Cobalt, "0");
        SetBadge(ServerBadge, ServerIcon, Tone.Slate);
        SetBadge(SyncBadge, SyncIcon, Tone.Slate);
        SetBadge(ProfileBadge, ProfileIcon, Tone.Slate);
    }

    private void TabButton_Click(object? sender, RoutedEventArgs e)
    {
        if (sender is Button { Tag: string tab }) SelectTab(tab);
    }

    private void SelectTab(string tab)
    {
        var text = Text;
        _selectedTab = tab;
        TodayPanel.IsVisible = tab == "Today";
        AppsPanel.IsVisible = tab == "Apps";
        InternetPanel.IsVisible = tab == "Internet";
        StatusPanel.IsVisible = tab == "Status";
        AboutPanel.IsVisible = tab == "About";
        foreach (var button in _tabButtons) button.SetClass("active", Equals(button.Tag, tab));
        HeadlineTitle.Text = tab switch
        {
            "Apps" => text.TabApps,
            "Internet" => text.TabInternet,
            "Status" => text.TabConnection,
            "About" => text.TabAbout,
            _ => text.HeadlineToday
        };
    }

    // ------------------------------------------------------------------ dialogs

    /// <summary>
    /// Shows one of the in-window dialogs and completes when it is answered. The awaiting caller
    /// never learns how it was closed beyond yes or no, which is all either dialog needs.
    /// </summary>
    private Task<bool> ShowOverlayAsync(Grid overlay, Control focusTarget)
    {
        CloseOverlay(false);
        var completion = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        _overlayResult = completion;
        _activeOverlay = overlay;
        overlay.IsVisible = true;
        // The dialog has not been laid out yet, so focus is handed over once it has.
        Dispatcher.UIThread.Post(() => focusTarget.Focus(), DispatcherPriority.Input);
        return completion.Task;
    }

    private void CloseOverlay(bool accepted)
    {
        if (_activeOverlay is not null) _activeOverlay.IsVisible = false;
        _activeOverlay = null;
        var result = _overlayResult;
        _overlayResult = null;
        result?.TrySetResult(accepted);
    }

    private void OnWindowKeyDown(object? sender, KeyEventArgs e)
    {
        if (_activeOverlay is null) return;
        if (e.Key == Key.Escape)
        {
            CloseOverlay(false);
            e.Handled = true;
        }
        else if (e.Key == Key.Enter && ReferenceEquals(_activeOverlay, RemoveOverlay))
        {
            CloseOverlay(true);
            e.Handled = true;
        }
    }

    private async void RemoveKidTimeButton_Click(object? sender, RoutedEventArgs e)
    {
        // One dialog at a time; a second click while the first is open would otherwise stack a
        // second request behind it.
        if (_removalDialogOpen) return;
        _removalDialogOpen = true;
        try
        {
            await RequestRemovalAsync();
        }
        catch (Exception exception)
        {
            CloseOverlay(false);
            SessionLogger.ReportFault(
                DiagnosticSeverities.Error,
                "The KidTime removal dialog failed.",
                exception);
            ShowRemovalResult(new DeviceRemovalResult(false, Text.RemovalDialogFailed));
            RemoveKidTimeButton.IsEnabled = true;
        }
        finally
        {
            _removalDialogOpen = false;
        }
    }

    private async Task RequestRemovalAsync()
    {
        var text = Text;
        RemovalInfo.Hide();
        EmailBox.Text = string.Empty;
        PasswordBox.Text = string.Empty;
        if (!await ShowOverlayAsync(RemoveOverlay, EmailBox))
        {
            PasswordBox.Text = string.Empty;
            return;
        }

        var email = EmailBox.Text ?? string.Empty;
        var password = PasswordBox.Text ?? string.Empty;
        PasswordBox.Text = string.Empty;
        if (string.IsNullOrWhiteSpace(email) || string.IsNullOrEmpty(password))
        {
            ShowRemovalResult(new DeviceRemovalResult(false, text.RemovalEnterCredentials));
            return;
        }

        RemoveKidTimeButton.IsEnabled = false;
        RemovalInfo.Show(Tone.Cobalt, text.CheckingParentAccount, text.CheckingParentAccountDetail);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        var result = await _removeKidTime(new ParentRemovalRequest(email, password), timeout.Token);
        ShowRemovalResult(result);
        RemoveKidTimeButton.IsEnabled = !result.Accepted;
    }

    private void ShowRemovalResult(DeviceRemovalResult result) =>
        RemovalInfo.Show(
            result.Accepted ? Tone.Emerald : Tone.Rose,
            result.Accepted ? Text.RemovalStarted : Text.RemovalNotDone,
            result.Message);

    // ------------------------------------------------------------------ extra time

    /// <summary>
    /// Draws the extra-time card from what the service offered on the last reply. The service
    /// decides whether asking is possible at all - the window never works that out for itself,
    /// because the buttons would then disagree with what the service would actually accept.
    ///
    /// At most one offer is shown: the PC's. An application that is running out gets its button
    /// on its own card in the Apps tab, where a child looks for it - rather than this card
    /// changing identity to whatever happens to be in the foreground.
    /// </summary>
    public void UpdateExtraTime(IReadOnlyList<TimeExtensionOffer>? offers)
    {
        var offer = offers?.FirstOrDefault(item => item.ApplicationIdentityKey is null);
        _extraTimeOffer = offer;
        if (offer is null)
        {
            if (_lastExtraTimeSignature is null) return;
            _lastExtraTimeSignature = null;
            ExtraTimeCard.IsVisible = false;
            return;
        }

        var text = Text;
        var signature = $"{text.Language}|{offer.ApplicationIdentityKey}|{offer.DisplayName}|{offer.State}|{offer.Minutes}";
        if (signature == _lastExtraTimeSignature) return;
        _lastExtraTimeSignature = signature;

        ExtraTimeCard.IsVisible = true;
        ExtraTimeScopeText.Text = text.ExtraTimeForScope(offer.DisplayName);
        // Only a request still waiting on an answer takes the button away. A grant that has been
        // used up, or a refusal, leaves it: the child may ask once more, up to the daily cap the
        // service enforces.
        var waiting = offer.State == TimeExtensionOfferState.Pending;
        ExtraTimeControls.IsVisible = !waiting;
        ExtraTimeDetailText.Text = offer.State switch
        {
            TimeExtensionOfferState.Pending => text.ExtraTimeWaitingForParent,
            TimeExtensionOfferState.Granted => text.ExtraTimeGrantedCaption(offer.Minutes),
            TimeExtensionOfferState.Denied => text.ExtraTimeDeniedCaption,
            _ => text.ExtraTimeChooseHowMuch
        };
        // The answer to the previous press is now the caption above, so the transient bar goes.
        if (waiting) ExtraTimeInfo.Hide();
    }

    /// <summary>
    /// Brings the window forward and opens the request straight away, for the thing that is
    /// running out. Called from the countdown card and the toast, where the child has already
    /// said what they want - making them find the button again would be a step for nothing.
    /// </summary>
    public void ShowExtraTimeRequest(TimeExtensionOffer? offer)
    {
        SelectTab(offer?.ApplicationIdentityKey is null ? "Today" : "Apps");
        Show();
        if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
        Activate();
        if (offer is { State: not TimeExtensionOfferState.Pending })
            _ = RequestExtraTimeAsync(offer, offer.ApplicationIdentityKey is null ? ExtraTimeInfo : AppsExtraTimeInfo);
    }

    private void ExtraTimeButton_Click(object? sender, RoutedEventArgs e)
    {
        if (_extraTimeOffer is not { } offer) return;
        _ = RequestExtraTimeAsync(offer, ExtraTimeInfo);
    }

    private void ApplicationExtraTimeButton_Click(object? sender, RoutedEventArgs e)
    {
        if (e.Source is not Button { Tag: string identityKey }) return;
        if (_applications.FirstOrDefault(card => card.IdentityKey == identityKey)?.Extension is not { } offer) return;
        _ = RequestExtraTimeAsync(offer, AppsExtraTimeInfo);
    }

    /// <summary>
    /// The one place an amount is chosen and a request is sent, whichever button started it.
    /// There is one slider and several things it can be about: the PC, or any application on the
    /// Apps tab.
    /// </summary>
    private async Task RequestExtraTimeAsync(TimeExtensionOffer offer, InfoBanner target)
    {
        // One dialog at a time; a second request would only replace the first one's answer.
        if (_extraTimeDialogOpen || _extraTimeRequestInFlight) return;
        _extraTimeDialogOpen = true;
        try
        {
            var text = Text;
            target.Hide();
            ExtraTimeDialogScope.Text = text.ExtraTimeForScope(offer.DisplayName);
            ExtraTimeSlider.Value = TimeExtensionPolicy.DefaultRequestMinutes;
            UpdateAmountText();
            if (!await ShowOverlayAsync(ExtraTimeOverlay, ExtraTimeSlider)) return;
            await SubmitExtraTimeAsync(offer, SnapMinutes(ExtraTimeSlider.Value), target);
        }
        catch (Exception exception)
        {
            CloseOverlay(false);
            SessionLogger.ReportFault(
                DiagnosticSeverities.Error,
                "The KidTime extra-time dialog failed.",
                exception);
        }
        finally
        {
            _extraTimeDialogOpen = false;
        }
    }

    private void OnExtraTimeSliderChanged(object? sender, AvaloniaPropertyChangedEventArgs e)
    {
        if (e.Property == RangeBase.ValueProperty) UpdateAmountText();
    }

    private void UpdateAmountText() =>
        ExtraTimeAmountText.Text = Text.ExtraTimeAmount(SnapMinutes(ExtraTimeSlider.Value));

    /// <summary>
    /// The slider snaps to its ticks already, but it reports a double and the service accepts
    /// only the stops.
    /// </summary>
    private static int SnapMinutes(double value) =>
        TimeExtensionPolicy.ClampToStep((int)Math.Round(value));

    private async Task SubmitExtraTimeAsync(TimeExtensionOffer offer, int minutes, InfoBanner target)
    {
        _extraTimeRequestInFlight = true;
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            var result = await _requestExtraTime(
                new TimeExtensionSubmission(minutes, offer.ApplicationIdentityKey),
                timeout.Token);
            ShowExtraTimeResult(target, result.Accepted, result.Message);
            // The service now holds the pending request, so the next reply repaints the cards.
            _lastExtraTimeSignature = null;
        }
        catch (Exception exception) when (exception is IOException or TimeoutException or OperationCanceledException)
        {
            SessionLogger.Information("The extra-time request could not reach the service.", exception);
            ShowExtraTimeResult(target, false, Text.ExtraTimeNotPossible);
        }
        catch (Exception exception)
        {
            SessionLogger.ReportFault(
                DiagnosticSeverities.Error,
                "The KidTime extra-time request failed.",
                exception);
        }
        finally
        {
            _extraTimeRequestInFlight = false;
        }
    }

    private static void ShowExtraTimeResult(InfoBanner target, bool accepted, string message) =>
        target.Show(accepted ? Tone.Emerald : Tone.Amber, message);

    // ------------------------------------------------------------------ status

    /// <summary>
    /// Called for every status the service sends. Rendering is skipped when nothing a person
    /// can see has changed, and the application list is updated in place, so an open window
    /// does not re-run layout for the whole page every two seconds.
    /// </summary>
    public void UpdateStatus(SessionStatusSnapshot status)
    {
        var text = Text;
        var cards = status.Applications
            .OrderBy(item => item.Allowance.IsAllowed)
            .ThenBy(item => item.DisplayName, StringComparer.CurrentCultureIgnoreCase)
            .Select(item => BuildApplicationCard(text, item))
            .ToList();

        // The timestamp is one text change and is the only thing that proves the window is live.
        UpdatedText.Text = text.LiveStatusUpdated(
            status.GeneratedAtUtc.ToLocalTime().ToString("HH:mm:ss", text.Culture));

        var signature = BuildSignature(text, status, cards);
        if (signature == _lastRenderedSignature) return;
        _lastRenderedSignature = signature;

        var screenTime = status.ScreenTime;
        var (gaugeProgress, gaugeBrush) = GaugeFor(screenTime);
        DailyGauge.Progress = gaugeProgress;
        DailyGauge.ArcBrush = gaugeBrush;
        if (screenTime.DailyLimitSeconds is int dailyLimit)
        {
            var remaining = screenTime.DailyRemainingSeconds ?? 0;
            RemainingText.Text = text.DurationLabel(remaining);
            RemainingCaption.Text = text.LeftToday;
            DailyUsageText.Text = text.UsedOf(
                text.DurationLabel(screenTime.TodayActiveSeconds),
                text.DurationLabel(dailyLimit));
        }
        else
        {
            RemainingText.Text = text.Unlimited;
            RemainingCaption.Text = text.NoDailyLimitCaption;
            DailyUsageText.Text = text.UsedToday(text.DurationLabel(screenTime.TodayActiveSeconds));
        }

        RemainingText.Foreground = screenTime.IsAllowed ? Palette.Ink : Palette.Rose;
        if (screenTime.BonusSeconds > 0)
        {
            BonusPill.Set(Tone.Amber, text.ExtraTimeAddedToday(screenTime.BonusSeconds / 60));
            BonusPill.IsVisible = true;
        }
        else
        {
            BonusPill.IsVisible = false;
        }

        var overall = screenTime.IsAllowed ? Tone.Emerald : Tone.Rose;
        var overallText = screenTime.IsAllowed ? text.BadgeAvailableNow : text.BadgeUnavailable;
        OverallBadge.Set(overall, overallText);
        RailStatusPill.Set(overall, overallText);
        HeadlineSubtitle.Text = status.ControlledUserName is { Length: > 0 } profile
            ? text.HeadlineSignedInAs(profile)
            : text.HeadlineLiveView;

        // Rose when the PC is shut outright, amber when it is only waiting for its next window.
        if (screenTime.IsAllowed)
            RestrictionInfo.Hide();
        else
            RestrictionInfo.Show(
                screenTime.Reason == BlockReason.OutsideAllowedSchedule ? Tone.Amber : Tone.Rose,
                text.ScreenTimeUnavailableTitle,
                screenTime.Message);

        ScheduleHeadline.Text = FormatScheduleHeadline(text, screenTime);
        ScheduleDetail.Text = FormatScheduleDetail(text, screenTime);
        UpdateSchedule(screenTime, status.GeneratedAtUtc);

        var serverTone = status.Server.IsConnected
            ? Tone.Emerald
            : status.Server.State switch
            {
                ServerConnectionState.NotEnrolled => Tone.Rose,
                ServerConnectionState.Connecting => Tone.Slate,
                _ => Tone.Amber
            };
        ServerStatusText.Text = status.Server.IsConnected ? text.Connected : text.Offline;
        ServerDetailText.Text = status.Server.IsConnected
            ? status.Server.LastSuccessfulContactUtc is { } contact
                ? text.ContactRelative(text.Relative(contact))
                : ConnectionMessage(text, status.Server.State)
            : ConnectionMessage(text, status.Server.State);
        SetBadge(ServerBadge, ServerIcon, serverTone);

        var syncFailed = status.Server.LastSynchronizationError is { Length: > 0 };
        SyncStatusText.Text = syncFailed
            ? text.SyncNeedsAttention
            : status.Server.LastSuccessfulSynchronizationUtc is null
                ? text.Waiting
                : text.Relative(status.Server.LastSuccessfulSynchronizationUtc);
        SyncDetailText.Text = syncFailed
            ? status.Server.LastSynchronizationError!
            : status.Server.LastSuccessfulSynchronizationUtc is null
                ? text.NoSuccessfulSyncYet
                : text.RulesSynchronized;
        SetBadge(
            SyncBadge,
            SyncIcon,
            syncFailed ? Tone.Rose : status.Server.LastSuccessfulSynchronizationUtc is null ? Tone.Slate : Tone.Emerald);

        ProfileStatusText.Text = status.ControlledUserName ?? text.NotSelected;
        ProfileDetailText.Text = text.CachedRuleRevision(status.RuleRevision);
        SetBadge(ProfileBadge, ProfileIcon, status.ControlledUserName is null ? Tone.Slate : Tone.Cobalt);

        MergeApplications(cards);
        AppsCountPill.Set(Tone.Cobalt, cards.Count.ToString(text.Culture));
        EmptyAppsCard.IsVisible = cards.Count == 0;
        ApplicationsItems.IsVisible = cards.Count != 0;

        RenderWebFiltering(text, status.DnsFiltering);
    }

    private static void SetBadge(Border badge, PathIcon icon, Tone tone)
    {
        badge.Background = tone.Background;
        icon.Foreground = tone.Text;
    }

    /// <summary>
    /// How full the ring is, and in what colour: cobalt while there is plenty, amber once a fifth
    /// is left, rose when the PC is shut. With no daily limit the ring is simply full.
    /// </summary>
    private static (double Progress, IBrush Brush) GaugeFor(TimeAllowanceStatus screenTime)
    {
        if (screenTime.DailyLimitSeconds is not int limit)
            return (100, screenTime.IsAllowed ? Palette.Primary : Palette.Rose);

        var percent = limit <= 0 ? 0 : Math.Clamp((screenTime.DailyRemainingSeconds ?? 0) * 100d / limit, 0, 100);
        var brush = !screenTime.IsAllowed ? Palette.Rose : percent <= 20 ? Palette.Amber : Palette.Primary;
        return (percent, brush);
    }

    /// <summary>
    /// Draws the 24-hour strip and the progress of the current window. The strip hides when the
    /// service sent no windows for today - an older service, or a day with none - rather than
    /// drawing a bar that says nothing.
    /// </summary>
    private void UpdateSchedule(TimeAllowanceStatus allowance, DateTimeOffset now)
    {
        var windows = allowance.TodayWindows;
        ScheduleStrip.IsVisible = windows is { Count: > 0 };
        ScheduleStrip.Windows = windows;
        ScheduleStrip.NowMinute = allowance.NowMinuteOfDay;

        if (allowance.ActiveSpecialPeriodName is { Length: > 0 } period)
        {
            SpecialPeriodPill.Set(Tone.Cobalt, period);
            SpecialPeriodPill.IsVisible = true;
        }
        else
        {
            SpecialPeriodPill.IsVisible = false;
        }

        var value = ScheduleProgressValue(allowance, now);
        ScheduleProgress.IsVisible = value >= 0;
        if (value >= 0) ScheduleProgress.Value = value;
    }

    /// <summary>
    /// Draws the Internet tab, and decides whether there is a tab at all. A household with no DNS
    /// filter gets no tab: an empty one would suggest something is being done that is not.
    ///
    /// Everything here is a description. The tab has no controls, because the thing it describes
    /// is not KidTime's to change - it belongs to the household's DNS server and to the parent.
    /// </summary>
    private void RenderWebFiltering(AgentStrings text, DnsFilteringSnapshot? filtering)
    {
        var available = filtering is not null && filtering.State != DnsFilteringState.NotConfigured;
        InternetTabButton.IsVisible = available;
        if (!available)
        {
            // The parent can remove the DNS server while the window is open on this tab.
            if (_selectedTab == "Internet") SelectTab("Today");
            return;
        }

        var snapshot = filtering!;
        var isOn = snapshot.State == DnsFilteringState.Active;
        var tone = isOn ? Tone.Emerald : Tone.Slate;
        FilterStateIcon.Data = isOn ? Icons.Shield : Icons.Block;
        SetBadge(FilterStateBadge, FilterStateIcon, tone);
        FilterStateTitle.Text = isOn ? text.WebFilterOnTitle : text.WebFilterOffTitle;
        FilterStateDetail.Text = isOn ? text.WebFilterOnDetail : text.WebFilterOffDetail;
        FilterStatePill.Set(tone, isOn ? text.BadgeFilterOn : text.BadgeFilterOff);

        // Only said when what is on screen is not current: this PC is offline, or the server itself
        // could not reach the DNS server. Saying it always would be noise on a working PC.
        FilterCheckedText.IsVisible = snapshot.IsStale;
        if (snapshot.IsStale)
            FilterCheckedText.Text = text.WebFilterLastChecked(text.Relative(snapshot.RetrievedAtUtc));

        _filterCategories.Clear();
        foreach (var category in snapshot.Categories)
        {
            _filterCategories.Add(new FilterCategoryViewModel(
                text.FilterCategoryName(category.Kind),
                text.WebFilterListCount(category.ListCount)));
        }

        FilterCategoriesCard.IsVisible = isOn;
        FilterCategoriesEmpty.IsVisible = _filterCategories.Count == 0;
        FilterCategoriesEmpty.Text = text.WebFilterNothingBlocked;
        FilterCategoryItems.IsVisible = _filterCategories.Count != 0;

        _filterSiteGroups.Clear();
        foreach (var group in snapshot.SiteGroups)
            _filterSiteGroups.Add(BuildSiteGroupCard(text, group));
        FilterSiteGroupsCard.IsVisible = isOn && _filterSiteGroups.Count > 0;
        // "Your parent set up a filter for the whole home network" is only true while there is
        // one, so the explanation goes with it rather than standing over an empty tab.
        FilterExplainCard.IsVisible = isOn;
    }

    private static FilterSiteGroupViewModel BuildSiteGroupCard(AgentStrings text, DnsSiteGroup group)
    {
        // The DNS server's own name for a set of sites is whatever the parent typed, usually
        // lower case ("roblox"). It is a proper name on the child's screen, so it is capitalized
        // here rather than in the contract - the server has no business deciding how it reads.
        var name = group.Name.Length > 0
            ? char.ToUpper(group.Name[0], text.Culture) + group.Name[1..]
            : group.Name;
        var detail = group.IsBlockedNow
            ? group.ChangesAtUtc is { } backAt
                ? text.WebFilterBackAt(text.Deadline(backAt))
                : text.WebFilterBlockedAlways
            : group.ChangesAtUtc is { } closesAt
                ? text.WebFilterClosesAt(text.Deadline(closesAt))
                : text.WebFilterNoScheduleYet;
        var hours = string.Join("   ·   ", group.Windows.Select(window => text.WebFilterWindowOnDays(
            text.WebFilterWindow(window.StartTime, window.EndTime),
            FormatDays(text, window.Days))));
        if (group.SiteCount > 0)
        {
            var sites = text.WebFilterSiteCount(group.SiteCount);
            hours = hours.Length == 0 ? sites : $"{hours}   ·   {sites}";
        }

        return new FilterSiteGroupViewModel(
            name,
            detail,
            hours,
            group.IsBlockedNow ? text.BadgeSitesBlocked : text.BadgeSitesAvailable,
            group.IsBlockedNow ? Tone.Rose : Tone.Emerald);
    }

    private static string FormatDays(AgentStrings text, IReadOnlyList<DayOfWeek> days) =>
        days.Count is 0 or 7
            ? text.WebFilterEveryDay
            : string.Join(", ", days
                .OrderBy(day => ((int)day + 6) % 7)
                .Select(day => text.Culture.DateTimeFormat.GetAbbreviatedDayName(day)));

    private sealed record FilterCategoryViewModel(string Name, string Detail);

    private sealed record FilterSiteGroupViewModel(
        string Name,
        string Detail,
        string Hours,
        string StatusText,
        Tone StatusTone);

    /// <summary>
    /// Replacing the item source rebuilds every card template. Matching on identity and writing
    /// only the changed values keeps the list still while the numbers move.
    /// </summary>
    private void MergeApplications(IReadOnlyList<ApplicationCardViewModel> cards)
    {
        for (var index = _applications.Count - 1; index >= 0; index--)
        {
            if (!cards.Any(card => card.IdentityKey == _applications[index].IdentityKey))
                _applications.RemoveAt(index);
        }

        for (var index = 0; index < cards.Count; index++)
        {
            var card = cards[index];
            var existing = _applications.FirstOrDefault(item => item.IdentityKey == card.IdentityKey);
            if (existing is null)
            {
                _applications.Insert(Math.Min(index, _applications.Count), card);
                continue;
            }

            existing.CopyFrom(card);
            var currentIndex = _applications.IndexOf(existing);
            if (currentIndex != index) _applications.Move(currentIndex, index);
        }
    }

    private static string BuildSignature(
        AgentStrings text,
        SessionStatusSnapshot status,
        IReadOnlyList<ApplicationCardViewModel> cards)
    {
        var builder = new StringBuilder();
        var screenTime = status.ScreenTime;
        builder.Append(text.Language).Append('|')
            .Append(screenTime.IsAllowed).Append('|')
            .Append(screenTime.Reason).Append('|')
            .Append(screenTime.Message).Append('|')
            .Append(text.DurationLabel(screenTime.TodayActiveSeconds)).Append('|')
            .Append(screenTime.DailyLimitSeconds).Append('|')
            .Append(screenTime.BonusSeconds).Append('|')
            .Append(text.DurationLabel(screenTime.DailyRemainingSeconds ?? 0)).Append('|')
            .Append(FormatScheduleHeadline(text, screenTime)).Append('|')
            .Append(FormatScheduleDetail(text, screenTime)).Append('|')
            .Append((int)ScheduleProgressValue(screenTime, status.GeneratedAtUtc)).Append('|')
            // The strip moves once a minute, and the service reports the minute, so the marker
            // repaints at that rate and not on every two-second sample.
            .Append(screenTime.NowMinuteOfDay).Append('|')
            .Append(screenTime.TodayWindows is { } windows ? string.Join(',', windows) : string.Empty).Append('|')
            .Append(screenTime.ActiveSpecialPeriodName).Append('|')
            .Append(status.ControlledUserName).Append('|')
            .Append(status.RuleRevision).Append('|')
            .Append(status.Server.IsConnected).Append('|')
            .Append(status.Server.State).Append('|')
            .Append(status.Server.LastSynchronizationError).Append('|')
            .Append(text.Relative(status.Server.LastSuccessfulSynchronizationUtc)).Append('|')
            .Append(text.Relative(status.Server.LastSuccessfulContactUtc)).Append('|')
            .Append(DnsSignature(text, status.DnsFiltering)).Append('|');
        foreach (var card in cards)
        {
            builder.Append(card.IdentityKey).Append(':')
                .Append(card.StatusText).Append(':')
                .Append(card.DailySummary).Append(':')
                .Append(card.ScheduleSummary).Append(':')
                .Append(card.ExtraTimeVisible).Append(';');
        }
        return builder.ToString();
    }

    /// <summary>
    /// Enough of the DNS picture to tell one rendering from another. A site group whose deadline
    /// only moves by seconds must not repaint the window, so the deadline enters the signature as
    /// the wording the child would read rather than as an instant.
    /// </summary>
    private static string DnsSignature(AgentStrings text, DnsFilteringSnapshot? filtering)
    {
        if (filtering is null) return "none";
        var builder = new StringBuilder();
        builder.Append(filtering.State).Append(':')
            .Append(filtering.IsStale).Append(':')
            .Append(text.Relative(filtering.RetrievedAtUtc)).Append(':');
        foreach (var category in filtering.Categories)
            builder.Append(category.Kind).Append('=').Append(category.ListCount).Append(',');
        foreach (var group in filtering.SiteGroups)
        {
            builder.Append(group.Name).Append('=')
                .Append(group.IsBlockedNow).Append('=')
                .Append(group.SiteCount).Append('=')
                .Append(group.ChangesAtUtc is { } change ? text.Deadline(change) : string.Empty)
                .Append(',');
        }

        return builder.ToString();
    }

    // ------------------------------------------------------------------ lifetime

    public void CloseForExit()
    {
        _allowClose = true;
        CloseOverlay(false);
        Close();
    }

    private void WindowClosing(object? sender, WindowClosingEventArgs e)
    {
        // Only the child's own close button hides the window. Windows ending the session and the
        // agent shutting down both have to be allowed through.
        if (_allowClose || e.CloseReason != WindowCloseReason.WindowClosing) return;
        e.Cancel = true;
        Hide();
    }

    /// <summary>Percentage of the current schedule window still left, or -1 when there is none.</summary>
    private static double ScheduleProgressValue(TimeAllowanceStatus allowance, DateTimeOffset now) =>
        allowance is
        {
            IsWithinSchedule: true,
            ScheduleAvailableSinceUtc: { } start,
            ScheduleAvailableUntilUtc: { } end
        } && end > start
            ? Math.Clamp((end - now).TotalSeconds * 100 / (end - start).TotalSeconds, 0, 100)
            : -1;

    private static string ConnectionMessage(AgentStrings text, ServerConnectionState state) => state switch
    {
        ServerConnectionState.NotEnrolled => text.DeviceNotEnrolled,
        ServerConnectionState.Connected => text.Connected,
        ServerConnectionState.Offline => text.OfflineCachedRules,
        _ => text.ConnectingToServer
    };

    private static ApplicationCardViewModel BuildApplicationCard(AgentStrings text, ApplicationTimeStatus application)
    {
        var allowance = application.Allowance;
        var status = application.IsManuallyBlocked
            ? text.AppStatusBlocked
            : allowance.Reason switch
            {
                BlockReason.DailyLimitReached => text.AppStatusLimitReached,
                BlockReason.OutsideAllowedSchedule => text.AppStatusOutsideSchedule,
                _ => text.AppStatusAvailable
            };
        // A request already waiting on an answer takes the button away; anything else leaves it.
        var canAsk = application.Extension is { State: not TimeExtensionOfferState.Pending };
        var dailySummary = allowance.DailyLimitSeconds is int limit
            ? text.AppDailySummary(
                text.DurationLabel(allowance.DailyRemainingSeconds ?? 0),
                text.DurationLabel(limit))
            : text.AppNoDailyLimit;
        var dailyPercent = allowance.DailyLimitSeconds is int dailyLimit && dailyLimit > 0
            ? Math.Clamp((allowance.DailyRemainingSeconds ?? 0) * 100d / dailyLimit, 0, 100)
            : 0;
        return new ApplicationCardViewModel(application.IdentityKey)
        {
            DisplayName = application.DisplayName,
            StatusText = status,
            StatusTone = allowance.IsAllowed ? Tone.Emerald : Tone.Rose,
            DailySummary = dailySummary,
            ScheduleSummary = FormatScheduleHeadline(text, allowance),
            DailyRemainingPercent = dailyPercent,
            ProgressBrush = !allowance.IsAllowed ? Palette.Rose : dailyPercent <= 20 ? Palette.Amber : Palette.Primary,
            DailyProgressVisible = allowance.DailyLimitSeconds is not null,
            Extension = application.Extension,
            ExtraTimeButtonText = text.ExtraTimeAskButton,
            ExtraTimeVisible = canAsk
        };
    }

    private static string FormatScheduleHeadline(AgentStrings text, TimeAllowanceStatus allowance)
    {
        if (!allowance.HasWeeklySchedule) return text.ScheduleAlwaysAvailable;
        if (allowance.IsWithinSchedule)
        {
            return allowance.ScheduleAvailableUntilUtc is { } until
                ? text.ScheduleAvailableUntil(text.Deadline(until))
                : text.ScheduleAvailableNow;
        }
        return allowance.ScheduleAvailableAgainUtc is { } available
            ? text.ScheduleAvailableAgain(text.Deadline(available))
            : text.ScheduleNoneThisWeek;
    }

    private static string FormatScheduleDetail(AgentStrings text, TimeAllowanceStatus allowance)
    {
        if (!allowance.HasWeeklySchedule) return text.ScheduleNoRestriction;
        if (allowance.IsWithinSchedule && allowance.ScheduleAvailableUntilUtc is { } until)
            return text.ScheduleRemainsInWindow(text.DurationLabel(
                Math.Max(0, (int)Math.Ceiling((until - DateTimeOffset.UtcNow).TotalSeconds))));
        if (!allowance.IsWithinSchedule && allowance.ScheduleAvailableAgainUtc is { } available)
            return text.ScheduleNextWindowBegins(text.Deadline(available));
        return allowance.IsWithinSchedule ? text.ScheduleCurrentAllows : text.ScheduleNoWindowFound;
    }

    private sealed class ApplicationCardViewModel(string identityKey) : INotifyPropertyChanged
    {
        private string _displayName = string.Empty;
        private string _statusText = string.Empty;
        private Tone _statusTone = Tone.Slate;
        private string _dailySummary = string.Empty;
        private string _scheduleSummary = string.Empty;
        private double _dailyRemainingPercent;
        private IBrush _progressBrush = Palette.Primary;
        private bool _dailyProgressVisible;
        private string _extraTimeButtonText = string.Empty;
        private bool _extraTimeVisible;
        private TimeExtensionOffer? _extension;

        public event PropertyChangedEventHandler? PropertyChanged;

        public string IdentityKey { get; } = identityKey;

        public string Initial => DisplayName.Length > 0 ? char.ToUpperInvariant(DisplayName[0]).ToString() : "?";

        public string DisplayName
        {
            get => _displayName;
            set
            {
                if (Set(ref _displayName, value)) Raise(nameof(Initial));
            }
        }

        public string StatusText { get => _statusText; set => Set(ref _statusText, value); }
        public Tone StatusTone { get => _statusTone; set => Set(ref _statusTone, value); }
        public string DailySummary { get => _dailySummary; set => Set(ref _dailySummary, value); }
        public string ScheduleSummary { get => _scheduleSummary; set => Set(ref _scheduleSummary, value); }
        public double DailyRemainingPercent { get => _dailyRemainingPercent; set => Set(ref _dailyRemainingPercent, value); }
        public IBrush ProgressBrush { get => _progressBrush; set => Set(ref _progressBrush, value); }
        public bool DailyProgressVisible { get => _dailyProgressVisible; set => Set(ref _dailyProgressVisible, value); }
        public string ExtraTimeButtonText { get => _extraTimeButtonText; set => Set(ref _extraTimeButtonText, value); }
        public bool ExtraTimeVisible { get => _extraTimeVisible; set => Set(ref _extraTimeVisible, value); }

        /// <summary>What the button acts on. Not bound - the click handler reads it.</summary>
        public TimeExtensionOffer? Extension { get => _extension; set => Set(ref _extension, value); }

        public void CopyFrom(ApplicationCardViewModel other)
        {
            DisplayName = other.DisplayName;
            StatusText = other.StatusText;
            StatusTone = other.StatusTone;
            DailySummary = other.DailySummary;
            ScheduleSummary = other.ScheduleSummary;
            DailyRemainingPercent = other.DailyRemainingPercent;
            ProgressBrush = other.ProgressBrush;
            DailyProgressVisible = other.DailyProgressVisible;
            ExtraTimeButtonText = other.ExtraTimeButtonText;
            ExtraTimeVisible = other.ExtraTimeVisible;
            Extension = other.Extension;
        }

        private bool Set<T>(ref T field, T value, [CallerMemberName] string? propertyName = null)
        {
            if (EqualityComparer<T>.Default.Equals(field, value)) return false;
            field = value;
            Raise(propertyName);
            return true;
        }

        private void Raise(string? propertyName) =>
            PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(propertyName));
    }
}
