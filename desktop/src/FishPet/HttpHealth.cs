using System;
using System.IO;

namespace FishPet;

internal sealed record HttpHealth(bool ready, string bodyStateFile, int pid, int port)
{
    internal static HttpHealth Create(string? bodyFile, int processId, int port, string? dshHome = null, string? userProfile = null) =>
        new(true, ResolveBodyStatePath(bodyFile, dshHome, userProfile), processId, port);

    internal static string ResolveBodyStatePath(string? bodyFile, string? dshHome = null, string? userProfile = null)
    {
        if (!string.IsNullOrWhiteSpace(bodyFile)) return Path.GetFullPath(bodyFile);
        dshHome = string.IsNullOrWhiteSpace(dshHome)
            ? Path.Combine(userProfile ?? Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".dsh")
            : dshHome;
        return Path.GetFullPath(Path.Combine(dshHome, "lanxi-body", "state.json"));
    }
}
