namespace LogisticsAPI.Services
{
    /// <summary>
    /// A request that was refused before anything was saved. The message is shown to the user.
    /// Never catch InvalidOperationException for this: a commit whose result is lost can throw it too.
    /// </summary>
    public class RefusedException : InvalidOperationException
    {
        public RefusedException(string message) : base(message)
        {
        }
    }
}
