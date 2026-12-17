using System.Globalization;
using KidTime.Domain.Localization;

namespace KidTime.SessionAgent;

/// <summary>
/// The language this session's UI is painted in. The service owns the choice - it arrives on
/// every reply from the pipe - so the agent only mirrors it and tells the window when it changed.
/// Until the first reply lands the agent shows English, which is also what the first paint uses.
/// </summary>
internal static class AgentUi
{
    private static AgentStrings _text = AgentStrings.English;

    public static AgentStrings Text => Volatile.Read(ref _text);

    /// <summary>Returns true when the language actually changed and the UI must be repainted.</summary>
    public static bool TrySetLanguage(AgentLanguage language)
    {
        var updated = AgentStrings.For(language);
        if (ReferenceEquals(Volatile.Read(ref _text), updated)) return false;
        Volatile.Write(ref _text, updated);
        ApplyCulture(updated);
        return true;
    }

    /// <summary>
    /// Number and date formatting follows the thread's culture, and a control formats with
    /// whatever culture its thread has when it does so; setting the framework default too keeps
    /// threads created later on the same language.
    /// </summary>
    private static void ApplyCulture(AgentStrings text)
    {
        CultureInfo.CurrentCulture = text.Culture;
        CultureInfo.CurrentUICulture = text.Culture;
        CultureInfo.DefaultThreadCurrentCulture = text.Culture;
        CultureInfo.DefaultThreadCurrentUICulture = text.Culture;
    }
}
