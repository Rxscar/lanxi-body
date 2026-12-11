using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;

namespace FishPet;

internal static class ParentProcessGuard
{
    internal static async Task WatchProcessAsync(int parentPid, Action onOrphaned, CancellationToken token)
    {
        Task parentExit;
        try
        {
            using var parent = Process.GetProcessById(parentPid);
            parentExit = parent.WaitForExitAsync(token);
            await WaitForExitThenShutdownAsync(parentExit, TimeSpan.FromSeconds(5), onOrphaned, token).ConfigureAwait(false);
        }
        catch (ArgumentException)
        {
            await WaitForExitThenShutdownAsync(Task.CompletedTask, TimeSpan.FromSeconds(5), onOrphaned, token).ConfigureAwait(false);
        }
        catch (InvalidOperationException)
        {
            await WaitForExitThenShutdownAsync(Task.CompletedTask, TimeSpan.FromSeconds(5), onOrphaned, token).ConfigureAwait(false);
        }
        catch (Win32Exception)
        {
            // If Windows will not let us inspect the parent, leave the pet alone rather than exiting unexpectedly.
        }
    }

    internal static async Task WaitForExitThenShutdownAsync(
        Task parentExit,
        TimeSpan gracePeriod,
        Action onOrphaned,
        CancellationToken token,
        Func<TimeSpan, CancellationToken, Task>? delay = null)
    {
        try
        {
            await parentExit.WaitAsync(token).ConfigureAwait(false);
            await (delay ?? Task.Delay)(gracePeriod, token).ConfigureAwait(false);
            if (!token.IsCancellationRequested) onOrphaned();
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested) { }
    }
}
