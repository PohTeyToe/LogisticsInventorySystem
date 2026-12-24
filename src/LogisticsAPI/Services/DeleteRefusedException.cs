namespace LogisticsAPI.Services
{
    /// <summary>
    /// A delete that was refused before anything was saved. The message is shown to the user.
    /// Controllers must not catch InvalidOperationException for this: a commit whose result is lost can throw it too.
    /// </summary>
    public class DeleteRefusedException : InvalidOperationException
    {
        public DeleteRefusedException(string message) : base(message)
        {
        }
    }
}
