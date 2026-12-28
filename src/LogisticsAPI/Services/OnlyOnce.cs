using LogisticsAPI.Data;
using LogisticsAPI.Models;
using Microsoft.EntityFrameworkCore;

namespace LogisticsAPI.Services
{
    public static class OnlyOnce
    {
        /// <summary>
        /// Does the work once for each number. The number is saved in the same transaction, and a repeated one gets what came
        /// of the first. So a client that got no answer can send the same request again.
        /// </summary>
        /// <param name="work">Saves what was asked for and returns its id.</param>
        public static async Task<(int Id, bool Repeated)> DoOnceAsync(
            this ApplicationDbContext context, string? key, string what, Func<Task<int>> work, int? reverses = null)
        {
            if (key == null && reverses == null) return (await work(), false);
            key ??= Guid.NewGuid().ToString();
            if (await FirstAsync(context, key, what) is { } known) return (known, true);

            await using var transaction = context.Database.IsRelational() ? await context.Database.BeginTransactionAsync() : null;
            try
            {
                var id = await work();
                context.RequestRecords.Add(new RequestRecord { Key = key, What = what, EntityId = id, ReversesId = reverses });
                await context.SaveChangesAsync();
                if (transaction != null) await transaction.CommitAsync();
                return (id, false);
            }
            catch (Exception e) when (e is DbUpdateException or RefusedException)
            {
                // It may have come twice at the same time. Then the other one was faster, and what it saved is also why this
                // one failed or was refused.
                if (transaction != null) await transaction.RollbackAsync();
                context.ChangeTracker.Clear();
                if (await FirstAsync(context, key, what) is { } first) return (first, true);
                throw;
            }
        }

        private static async Task<int?> FirstAsync(ApplicationDbContext context, string key, string what)
        {
            var record = await context.RequestRecords.AsNoTracking().FirstOrDefaultAsync(r => r.Key == key);
            if (record != null && record.What != what)
                throw new RefusedException("This request number was already used for something else.");
            return record?.EntityId;
        }
    }
}
