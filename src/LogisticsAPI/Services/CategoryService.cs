using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using LogisticsAPI.Models;
using Microsoft.EntityFrameworkCore;

namespace LogisticsAPI.Services
{
    public class CategoryService : ICategoryService
    {
        private readonly ApplicationDbContext _context;

        public CategoryService(ApplicationDbContext context)
        {
            _context = context;
        }

        public async Task<IEnumerable<CategoryResponse>> GetAllCategoriesAsync()
        {
            return await _context.Categories
                .Include(c => c.InventoryItems)
                .Select(c => new CategoryResponse
                {
                    Id = c.Id,
                    Name = c.Name,
                    Description = c.Description,
                    ItemCount = c.InventoryItems.Count
                })
                .ToListAsync();
        }

        public async Task<CategoryResponse?> GetCategoryByIdAsync(int id)
        {
            var category = await _context.Categories
                .Include(c => c.InventoryItems)
                .FirstOrDefaultAsync(c => c.Id == id);

            if (category == null)
                return null;

            return new CategoryResponse
            {
                Id = category.Id,
                Name = category.Name,
                Description = category.Description,
                ItemCount = category.InventoryItems.Count
            };
        }

        public async Task<CategoryResponse> CreateCategoryAsync(CreateCategoryRequest request)
        {
            await RefuseUsedNameAsync(request.Name);

            var category = new Category
            {
                Name = request.Name,
                Description = request.Description
            };

            _context.Categories.Add(category);
            await _context.SaveChangesAsync();

            return new CategoryResponse
            {
                Id = category.Id,
                Name = category.Name,
                Description = category.Description,
                ItemCount = 0
            };
        }

        public async Task<CategoryResponse?> UpdateCategoryAsync(int id, CreateCategoryRequest request)
        {
            var category = await _context.Categories.FindAsync(id);
            if (category == null)
                return null;

            await RefuseUsedNameAsync(request.Name, id);

            category.Name = request.Name;
            category.Description = request.Description;
            await _context.SaveChangesAsync();

            return new CategoryResponse
            {
                Id = category.Id,
                Name = category.Name,
                Description = category.Description,
                ItemCount = await _context.InventoryItems.CountAsync(i => i.CategoryId == id)
            };
        }

        // The database refuses a second category with the same name too, but then the answer cannot say why.
        private async Task RefuseUsedNameAsync(string name, int? id = null)
        {
            if (await _context.Categories.AnyAsync(c => c.Name == name && c.Id != id))
                throw new RefusedException($"A category named '{name}' already exists.");
        }

        public async Task<bool> DeleteCategoryAsync(int id)
        {
            var category = await _context.Categories
                .Include(c => c.InventoryItems)
                .FirstOrDefaultAsync(c => c.Id == id);

            if (category == null)
                return false;

            if (category.InventoryItems.Any())
                throw new RefusedException("Cannot delete category with associated inventory items.");

            _context.Categories.Remove(category);
            await _context.SaveChangesAsync();
            return true;
        }
    }
}
