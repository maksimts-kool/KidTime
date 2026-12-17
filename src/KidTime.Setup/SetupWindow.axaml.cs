using Avalonia.Controls;
using Avalonia.Controls.Primitives;
using Avalonia.Interactivity;
using Avalonia.Media;
using KidTime.Domain.Contracts;
using KidTime.Ui;

namespace KidTime.Setup;

public partial class SetupWindow : Window
{
    private const int ConnectionStepIndex = 0;
    private const int AccountStepIndex = 1;
    private const int ConnectStepIndex = 2;

    private static readonly IBrush PendingLine = Palette.Brush("#CBD5E1");
    private static readonly IBrush ConnectorLine = Palette.Brush("#E2E8F0");

    private readonly StepIndicator[] _stepIndicators;
    private LocalAccount? _childAccount;
    private int _step;
    private bool _installing;
    private bool _finished;
    private bool _alreadyConnected;
    private bool _applyingSetupCode;

    public SetupWindow()
    {
        InitializeComponent();
        _stepIndicators =
        [
            new StepIndicator(Step1Circle, Step1Number, Step1Check, Step1Label),
            new StepIndicator(Step2Circle, Step2Number, Step2Check, Step2Label),
            new StepIndicator(Step3Circle, Step3Number, Step3Check, Step3Label)
        ];

        ServerUrlBox.TextChanged += Input_TextChanged;
        EnrollmentCodeBox.TextChanged += Input_TextChanged;
        RefreshAccountsButton.Click += RefreshAccountsButton_Click;
        // The account cards live in a data template, which cannot name a handler, so the
        // selection is caught as it bubbles up to the list.
        AccountItems.AddHandler(ToggleButton.IsCheckedChangedEvent, Account_Checked);
        BackButton.Click += BackButton_Click;
        NextButton.Click += NextButton_Click;
        FinishButton.Click += FinishButton_Click;
        Loaded += OnLoaded;
    }

    private async void OnLoaded(object? sender, RoutedEventArgs e)
    {
        SummaryComputer.Text = Environment.MachineName;
        SummaryWindows.Text = Environment.OSVersion.VersionString;
        if (File.Exists(InstallerEngine.CredentialPath))
        {
            _alreadyConnected = true;
            ConnectionInfo.Show(
                Tone.Rose,
                "This PC is already connected",
                "Manage it from the KidTime web panel, or remove KidTime from this PC first, then run setup again.");
        }

        GoToStep(ConnectionStepIndex);
        ServerUrlBox.Focus();
        await LoadAccountsAsync();
    }

    private void Input_TextChanged(object? sender, TextChangedEventArgs e)
    {
        if (_applyingSetupCode) return;
        ApplySetupCodeIfPasted();
        UpdateValidation();
    }

    /// <summary>
    /// A setup code carries the server URL as well, so pasting one fills both required options.
    /// </summary>
    private void ApplySetupCodeIfPasted()
    {
        if (!SetupCode.TryParse(EnrollmentCodeBox.Text ?? string.Empty, out var serverUrl, out var enrollmentCode)) return;
        _applyingSetupCode = true;
        ServerUrlBox.Text = serverUrl;
        EnrollmentCodeBox.Text = enrollmentCode;
        EnrollmentCodeBox.CaretIndex = enrollmentCode.Length;
        _applyingSetupCode = false;
        if (_alreadyConnected) return;
        ConnectionInfo.Show(
            Tone.Emerald,
            "Setup code applied",
            "The server URL and the enrollment code were filled in for you.");
    }

    private void UpdateValidation()
    {
        var url = (ServerUrlBox.Text ?? string.Empty).Trim();
        SetError(
            ServerUrlError,
            url.Length > 0 && !TryGetServerUrl(out _)
                ? "Enter the full HTTPS address shown by Add device, for example https://parent-pc:5081."
                : null);

        var code = (EnrollmentCodeBox.Text ?? string.Empty).Trim();
        SetError(
            EnrollmentCodeError,
            code.Length > 0 && !TryGetEnrollmentCode(out _)
                ? "This code is incomplete. Copy it again from Add device; it expires after 30 minutes."
                : null);

        UpdateNavigation();
    }

    private bool TryGetServerUrl(out string serverUrl)
    {
        serverUrl = string.Empty;
        if (!Uri.TryCreate((ServerUrlBox.Text ?? string.Empty).Trim(), UriKind.Absolute, out var uri)
            || uri.Scheme != Uri.UriSchemeHttps)
            return false;
        serverUrl = uri.GetLeftPart(UriPartial.Path).TrimEnd('/');
        return serverUrl.Length > 0;
    }

    private bool TryGetEnrollmentCode(out string enrollmentCode)
    {
        enrollmentCode = (EnrollmentCodeBox.Text ?? string.Empty).Trim();
        return EnrollmentCode.TryParse(enrollmentCode, out var token, out _) && token.Length >= 20;
    }

    private async Task LoadAccountsAsync()
    {
        RefreshAccountsButton.IsEnabled = false;
        _childAccount = null;
        try
        {
            var accounts = await Task.Run(LocalAccountDiscovery.GetStandardUsers);
            AccountItems.ItemsSource = accounts;
            if (accounts.Count == 0)
                AccountsInfo.Show(
                    Tone.Amber,
                    "No standard account was found",
                    "Create a standard (non-administrator) Windows account for the child in Settings, then select Refresh.");
            else
                AccountsInfo.Hide();
        }
        catch (Exception exception)
        {
            AccountItems.ItemsSource = Array.Empty<LocalAccount>();
            AccountsInfo.Show(Tone.Rose, "Windows accounts could not be listed", exception.Message);
        }
        finally
        {
            RefreshAccountsButton.IsEnabled = true;
            UpdateNavigation();
        }
    }

    private async void RefreshAccountsButton_Click(object? sender, RoutedEventArgs e) => await LoadAccountsAsync();

    private void Account_Checked(object? sender, RoutedEventArgs e)
    {
        if (e.Source is RadioButton { IsChecked: true, Tag: LocalAccount account }) _childAccount = account;
        UpdateNavigation();
    }

    private void BackButton_Click(object? sender, RoutedEventArgs e)
    {
        if (_step > ConnectionStepIndex) GoToStep(_step - 1);
    }

    private async void NextButton_Click(object? sender, RoutedEventArgs e)
    {
        if (!CanLeaveCurrentStep()) return;
        if (_step < ConnectStepIndex)
        {
            GoToStep(_step + 1);
            return;
        }

        await ConnectAsync();
    }

    private void FinishButton_Click(object? sender, RoutedEventArgs e) => Close();

    private bool CanLeaveCurrentStep() => !_alreadyConnected && !_installing && _step switch
    {
        ConnectionStepIndex => TryGetServerUrl(out _) && TryGetEnrollmentCode(out _),
        AccountStepIndex => _childAccount is not null,
        _ => _childAccount is not null && TryGetServerUrl(out _) && TryGetEnrollmentCode(out _)
    };

    private void GoToStep(int step)
    {
        _step = step;
        ConnectionStep.IsVisible = step == ConnectionStepIndex;
        AccountStep.IsVisible = step == AccountStepIndex;
        ConnectStep.IsVisible = step == ConnectStepIndex;
        if (step == ConnectStepIndex)
        {
            SummaryServer.Text = TryGetServerUrl(out var serverUrl) ? serverUrl : (ServerUrlBox.Text ?? string.Empty).Trim();
            SummaryAccount.Text = _childAccount?.Label ?? string.Empty;
        }

        UpdateStepper();
        UpdateNavigation();
    }

    private void UpdateNavigation()
    {
        if (_finished) return;
        BackButton.IsEnabled = _step > ConnectionStepIndex && !_installing;
        NextButton.IsEnabled = CanLeaveCurrentStep();
        NextText.Text = _step == ConnectStepIndex ? "Connect" : "Next";
        NextIcon.Data = _step == ConnectStepIndex ? Icons.Connection : Icons.ArrowRight;
        if (_installing) return;
        StatusText.Text = _alreadyConnected
            ? "KidTime is already installed on this PC"
            : _step switch
            {
                ConnectionStepIndex => "Step 1 of 3 · Enter the server URL and enrollment code",
                AccountStepIndex => "Step 2 of 3 · Choose the child's Windows account",
                _ => NextButton.IsEnabled ? "Step 3 of 3 · Ready to connect" : "Step 3 of 3 · Complete the earlier steps first"
            };
    }

    /// <summary>
    /// Cobalt for the step in hand, emerald with a tick for the ones behind it, a plain outline
    /// for the ones still ahead; the line between two steps turns emerald once it has been crossed.
    /// </summary>
    private void UpdateStepper()
    {
        for (var index = 0; index < _stepIndicators.Length; index++)
        {
            var indicator = _stepIndicators[index];
            var done = _finished || index < _step;
            var active = !_finished && index == _step;
            var fill = done ? Palette.Emerald : active ? Palette.Primary : Palette.Surface;
            indicator.Circle.Background = fill;
            indicator.Circle.BorderBrush = done || active ? fill : PendingLine;
            indicator.Number.IsVisible = !done;
            indicator.Number.Foreground = active ? Brushes.White : Palette.InkMuted;
            indicator.Check.IsVisible = done;
            indicator.Label.Foreground = done || active ? Palette.Ink : Palette.InkMuted;
        }

        Connector1.Background = _finished || _step >= AccountStepIndex ? Palette.Emerald : ConnectorLine;
        Connector2.Background = _finished || _step >= ConnectStepIndex ? Palette.Emerald : ConnectorLine;
    }

    private async Task ConnectAsync()
    {
        if (!TryGetServerUrl(out var serverUrl) || !TryGetEnrollmentCode(out var enrollmentCode) || _childAccount is null) return;

        _installing = true;
        ConnectError.Hide();
        InstallProgress.Value = 0;
        InstallProgress.IsVisible = true;
        UpdateNavigation();
        try
        {
            var progress = new Progress<InstallationProgress>(update =>
            {
                StatusText.Text = update.Message;
                InstallProgress.Value = update.Percent;
            });
            await InstallerEngine.InstallAsync(
                new InstallationRequest(serverUrl, enrollmentCode, _childAccount),
                progress,
                CancellationToken.None);
            ShowCompleted();
        }
        catch (Exception exception)
        {
            ConnectError.Show(Tone.Rose, "Could not connect this PC", exception.Message);
            StatusText.Text = "Setup could not connect this PC";
            InstallProgress.IsVisible = false;
        }
        finally
        {
            _installing = false;
            UpdateNavigation();
        }
    }

    private void ShowCompleted()
    {
        _finished = true;
        ConnectionStep.IsVisible = false;
        AccountStep.IsVisible = false;
        ConnectStep.IsVisible = false;
        DoneStep.IsVisible = true;
        DoneDetail.Text = $"KidTime is running and now controls {_childAccount?.AccountName}. The parent web panel shows this PC as connected within a few seconds.";
        StatusText.Text = "Setup finished";
        InstallProgress.Value = 100;
        InstallProgress.IsVisible = false;
        BackButton.IsVisible = false;
        NextButton.IsVisible = false;
        FinishButton.IsVisible = true;
        FinishButton.Focus();
        UpdateStepper();
    }

    private static void SetError(TextBlock target, string? message)
    {
        target.Text = message ?? string.Empty;
        target.IsVisible = message is not null;
    }

    protected override void OnClosing(WindowClosingEventArgs e)
    {
        if (_installing)
        {
            e.Cancel = true;
            StatusText.Text = "Setup is still installing. Please wait for it to finish.";
            return;
        }

        base.OnClosing(e);
    }

    private sealed record StepIndicator(Border Circle, TextBlock Number, PathIcon Check, TextBlock Label);
}
