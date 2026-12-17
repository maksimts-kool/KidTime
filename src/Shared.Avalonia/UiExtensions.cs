using Avalonia;

namespace KidTime.Ui;

internal static class UiExtensions
{
    /// <summary>Adds or removes a style class, doing nothing when it is already as asked.</summary>
    public static void SetClass(this StyledElement element, string name, bool present)
    {
        var classes = element.Classes;
        if (present)
        {
            if (!classes.Contains(name)) classes.Add(name);
        }
        else
        {
            classes.Remove(name);
        }
    }
}
