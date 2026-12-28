using LogisticsAPI.DTOs;
using LogisticsAPI.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace LogisticsAPI.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    [Produces("application/json", "application/xml")]
    [Authorize]
    public class StockMovementController : ControllerBase
    {
        private readonly IStockMovementService _stockMovementService;

        public StockMovementController(IStockMovementService stockMovementService)
        {
            _stockMovementService = stockMovementService;
        }

        [HttpGet]
        public async Task<ActionResult<IEnumerable<StockMovementResponse>>> GetMovements(
            [FromQuery] int? itemId = null,
            [FromQuery] string? type = null,
            [FromQuery] int limit = 50)
        {
            var movements = await _stockMovementService.GetMovementsAsync(itemId, type, limit);
            return Ok(movements);
        }

        [HttpPost]
        public async Task<ActionResult<StockMovementResponse>> RecordMovement(
            [FromBody] CreateStockMovementRequest request)
        {
            if (!ModelState.IsValid)
                return BadRequest(ModelState);

            try
            {
                var movement = await _stockMovementService.RecordMovementAsync(request);
                return CreatedAtAction(nameof(GetMovements), null, movement);
            }
            catch (RefusedException ex)
            {
                return BadRequest(ex.Message);
            }
        }

        /// <summary>Undo: puts back what this movement has taken out. The database allows it once.</summary>
        [HttpPost("{id}/reverse")]
        public async Task<ActionResult<StockMovementResponse>> ReverseMovement(int id, [FromBody] ReverseStockMovementRequest request)
        {
            var movement = await _stockMovementService.ReverseMovementAsync(id, request);
            return movement == null ? NotFound() : CreatedAtAction(nameof(GetMovements), null, movement);
        }

        [HttpGet("item/{itemId}/history")]
        public async Task<ActionResult<IEnumerable<StockMovementResponse>>> GetItemHistory(int itemId)
        {
            var movements = await _stockMovementService.GetItemHistoryAsync(itemId);
            return Ok(movements);
        }

        [HttpPost("transfer")]
        public async Task<ActionResult<StockTransferResponse>> TransferStock(
            [FromBody] StockTransferRequest request)
        {
            if (!ModelState.IsValid)
                return BadRequest(ModelState);

            try
            {
                var result = await _stockMovementService.TransferStockAsync(request);
                return Ok(result);
            }
            catch (RefusedException ex)
            {
                return BadRequest(ex.Message);
            }
        }
    }
}
