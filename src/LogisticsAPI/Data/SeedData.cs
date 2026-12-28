using System.Data.Common;
using System.Text.RegularExpressions;
using LogisticsAPI.Models;
using LogisticsAPI.Services;
using Microsoft.EntityFrameworkCore;

namespace LogisticsAPI.Data
{
    public static class SeedData
    {
        public static async Task InitializeAsync(ApplicationDbContext context)
        {
            await context.Database.EnsureCreatedAsync();
            await AddRequestRecordsAsync(context);

            // Skip if data already exists
            if (await context.Categories.IgnoreQueryFilters().AnyAsync())
                return;

            // Tenant
            var tenant = new Tenant
            {
                Name = "Default Organization",
                ContactEmail = "admin@logistics.local",
                IsActive = true
            };
            context.Tenants.Add(tenant);
            await context.SaveChangesAsync();

            await AddSampleDataAsync(context, tenant.Id);
        }

        /// <summary>A database from before the numbered requests has no table for them, and EnsureCreated adds none.</summary>
        public static async Task AddRequestRecordsAsync(ApplicationDbContext context)
        {
            if (!context.Database.IsRelational()) return;
            try
            {
                await context.RequestRecords.IgnoreQueryFilters().AnyAsync();
                return;
            }
            catch (DbException) { /* No such table. */ }
            var statements = Regex.Split(context.Database.GenerateCreateScript(), @"^GO\s*$|;\s*$", RegexOptions.Multiline);
            try
            {
                foreach (var statement in statements.Where(s => s.Contains(nameof(context.RequestRecords))))
                    await context.Database.ExecuteSqlRawAsync(statement);
            }
            catch (DbException)
            {
                await context.RequestRecords.IgnoreQueryFilters().AnyAsync(); // Fine if another start has just added it.
            }
        }

        /// <summary>
        /// Made-up data whose figures agree: an order's total is the sum of its lines, and every stock movement fits the
        /// quantity that the item has now.
        /// </summary>
        public static async Task AddSampleDataAsync(ApplicationDbContext context, int tenantId)
        {
            context.SetUser("Sample data");
            var now = DateTime.UtcNow;

            // Categories
            var categories = new[]
            {
                new Category { Name = "Electronics", Description = "Electronic components, boards, and computing peripherals", TenantId = tenantId },
                new Category { Name = "Hardware & Fasteners", Description = "Bolts, screws, nuts, brackets, and structural hardware", TenantId = tenantId },
                new Category { Name = "Packaging Materials", Description = "Boxes, tape, wrap, and shipping supplies", TenantId = tenantId },
                new Category { Name = "Raw Materials", Description = "Steel, copper, aluminum, and other base materials", TenantId = tenantId },
                new Category { Name = "Safety Equipment", Description = "PPE, first aid, fire safety, and compliance gear", TenantId = tenantId },
                new Category { Name = "Lighting & Electrical", Description = "LED panels, wiring, conduit, and electrical components", TenantId = tenantId }
            };
            context.Categories.AddRange(categories);
            await context.SaveChangesAsync();

            // Warehouses
            var warehouses = new[]
            {
                new Warehouse { Name = "Main Distribution Center", Address = "100 Industrial Blvd, Toronto, ON M5V 2T6", Capacity = 10000, TenantId = tenantId },
                new Warehouse { Name = "Overflow Storage B", Address = "450 Logistics Dr, Markham, ON L3R 5Z2", Capacity = 8000, TenantId = tenantId },
                new Warehouse { Name = "Cold Storage Unit", Address = "22 Commerce St, Mississauga, ON L5B 1M8", Capacity = 200, TenantId = tenantId },
                new Warehouse { Name = "Hazmat Bay", Address = "88 Restricted Access Rd, Brampton, ON L6T 4E2", Capacity = 150, TenantId = tenantId }
            };
            context.Warehouses.AddRange(warehouses);
            await context.SaveChangesAsync();

            // Suppliers
            var suppliers = new[]
            {
                new Supplier { Name = "Acme Industrial Supply", ContactEmail = "orders@acme.example.com", Phone = "416-555-0101", Address = "200 Tech Park, Toronto, ON", TenantId = tenantId },
                new Supplier { Name = "Pacific Metals Co.", ContactEmail = "sales@pacific-metals.example.com", Phone = "905-555-0102", Address = "55 Smelter Way, Hamilton, ON", TenantId = tenantId },
                new Supplier { Name = "Bright Star Lighting", ContactEmail = "wholesale@bright-star.example.com", Phone = "647-555-0103", Address = "12 Edison Ave, Vaughan, ON", TenantId = tenantId },
                new Supplier { Name = "SafeGuard Equipment Inc.", ContactEmail = "info@safeguard.example.com", Phone = "905-555-0104", Address = "310 Safety Blvd, Oakville, ON", TenantId = tenantId },
                new Supplier { Name = "PackRight Solutions", ContactEmail = "bulk@packright.example.com", Phone = "416-555-0105", Address = "78 Corrugated Lane, Etobicoke, ON", TenantId = tenantId }
            };
            context.Suppliers.AddRange(suppliers);
            await context.SaveChangesAsync();

            var catElectronics = categories[0];
            var catHardware = categories[1];
            var catPackaging = categories[2];
            var catRawMaterials = categories[3];
            var catSafety = categories[4];
            var catLighting = categories[5];

            var whMain = warehouses[0];
            var whOverflow = warehouses[1];
            var whCold = warehouses[2];
            var whHazmat = warehouses[3];

            // Inventory Items (30+ items, at least 3 below reorder level)
            var items = new[]
            {
                // Electronics (6 items)
                new InventoryItem { SKU = "MCB-ARM-001", Name = "ARM Cortex-M4 Dev Board", Description = "STM32F4 development board with debugger", Quantity = 45, UnitPrice = 38.50m, CategoryId = catElectronics.Id, WarehouseId = whMain.Id, ReorderLevel = 10, TenantId = tenantId },
                new InventoryItem { SKU = "SEN-TMP-002", Name = "Temperature Sensor Module", Description = "DS18B20 waterproof temperature probe, 1m cable", Quantity = 180, UnitPrice = 6.75m, CategoryId = catElectronics.Id, WarehouseId = whMain.Id, ReorderLevel = 40, TenantId = tenantId },
                new InventoryItem { SKU = "CBL-ETH-003", Name = "Cat6 Ethernet Cable 3m", Description = "Shielded Cat6 patch cable, RJ45, blue", Quantity = 320, UnitPrice = 4.25m, CategoryId = catElectronics.Id, WarehouseId = whOverflow.Id, ReorderLevel = 80, TenantId = tenantId },
                new InventoryItem { SKU = "PSU-24V-004", Name = "24V DC Power Supply 5A", Description = "Industrial DIN-rail mount switching PSU", Quantity = 22, UnitPrice = 47.99m, CategoryId = catElectronics.Id, WarehouseId = whMain.Id, ReorderLevel = 8, TenantId = tenantId },
                new InventoryItem { SKU = "RLY-SSR-005", Name = "Solid State Relay 40A", Description = "DC-AC SSR, 3-32V input, 24-380V output", Quantity = 3, UnitPrice = 18.90m, CategoryId = catElectronics.Id, WarehouseId = whHazmat.Id, ReorderLevel = 15, TenantId = tenantId }, // BELOW REORDER
                new InventoryItem { SKU = "DSP-LCD-006", Name = "7-inch LCD Touch Display", Description = "1024x600 IPS capacitive touch panel, HDMI", Quantity = 14, UnitPrice = 89.00m, CategoryId = catElectronics.Id, WarehouseId = whOverflow.Id, ReorderLevel = 5, TenantId = tenantId },

                // Hardware & Fasteners (6 items)
                new InventoryItem { SKU = "STL-BLT-010", Name = "M8x40 Hex Bolt Grade 8.8", Description = "Hot-dip galvanized steel hex bolt, DIN 931", Quantity = 2400, UnitPrice = 0.18m, CategoryId = catHardware.Id, WarehouseId = whMain.Id, ReorderLevel = 500, TenantId = tenantId },
                new InventoryItem { SKU = "STL-NUT-011", Name = "M8 Hex Nut Grade 8", Description = "Zinc-plated hex nut, DIN 934", Quantity = 3100, UnitPrice = 0.08m, CategoryId = catHardware.Id, WarehouseId = whMain.Id, ReorderLevel = 500, TenantId = tenantId },
                new InventoryItem { SKU = "STL-WSH-012", Name = "M8 Flat Washer", Description = "Stainless steel 304 flat washer, DIN 125", Quantity = 4500, UnitPrice = 0.04m, CategoryId = catHardware.Id, WarehouseId = whOverflow.Id, ReorderLevel = 1000, TenantId = tenantId },
                new InventoryItem { SKU = "CPR-WRE-002", Name = "Copper Wire Spool 2.5mm", Description = "Bare copper wire, 50m spool, 99.9% purity", Quantity = 8, UnitPrice = 62.00m, CategoryId = catHardware.Id, WarehouseId = whHazmat.Id, ReorderLevel = 12, TenantId = tenantId }, // BELOW REORDER
                new InventoryItem { SKU = "BRK-ANG-013", Name = "L-Bracket 90deg 100mm", Description = "Heavy-duty galvanized steel angle bracket", Quantity = 340, UnitPrice = 2.15m, CategoryId = catHardware.Id, WarehouseId = whMain.Id, ReorderLevel = 100, TenantId = tenantId },
                new InventoryItem { SKU = "SCR-WD-014", Name = "Wood Screw #10x2.5in", Description = "Yellow zinc coated, Phillips flat head, box of 100", Quantity = 75, UnitPrice = 8.50m, CategoryId = catHardware.Id, WarehouseId = whOverflow.Id, ReorderLevel = 20, TenantId = tenantId },

                // Packaging Materials (5 items)
                new InventoryItem { SKU = "BOX-CRG-020", Name = "Corrugated Box 18x12x10", Description = "Single-wall 32ECT kraft corrugated shipping box", Quantity = 600, UnitPrice = 1.85m, CategoryId = catPackaging.Id, WarehouseId = whOverflow.Id, ReorderLevel = 150, TenantId = tenantId },
                new InventoryItem { SKU = "TPE-PKG-021", Name = "Packing Tape 48mm Clear", Description = "Hot-melt adhesive, 100m roll, 2.0mil thick", Quantity = 144, UnitPrice = 3.20m, CategoryId = catPackaging.Id, WarehouseId = whOverflow.Id, ReorderLevel = 36, TenantId = tenantId },
                new InventoryItem { SKU = "WRP-BBL-022", Name = "Bubble Wrap Roll 300mm", Description = "Small bubble 10mm, 100m roll, perforated every 30cm", Quantity = 28, UnitPrice = 22.50m, CategoryId = catPackaging.Id, WarehouseId = whMain.Id, ReorderLevel = 10, TenantId = tenantId },
                new InventoryItem { SKU = "PLT-WD-023", Name = "Wooden Pallet 48x40", Description = "GMA standard 4-way entry hardwood pallet", Quantity = 55, UnitPrice = 18.00m, CategoryId = catPackaging.Id, WarehouseId = whMain.Id, ReorderLevel = 15, TenantId = tenantId },
                new InventoryItem { SKU = "LBL-SHP-024", Name = "Shipping Label Roll 4x6", Description = "Direct thermal labels, 500/roll, compatible with Zebra", Quantity = 12, UnitPrice = 14.99m, CategoryId = catPackaging.Id, WarehouseId = whOverflow.Id, ReorderLevel = 8, TenantId = tenantId },

                // Raw Materials (5 items)
                new InventoryItem { SKU = "ALU-SHT-030", Name = "Aluminum Sheet 4x8ft 1mm", Description = "6061-T6 aluminum alloy sheet, mill finish", Quantity = 35, UnitPrice = 145.00m, CategoryId = catRawMaterials.Id, WarehouseId = whMain.Id, ReorderLevel = 10, TenantId = tenantId },
                new InventoryItem { SKU = "STL-BAR-031", Name = "Steel Round Bar 25mm", Description = "AISI 1045 carbon steel, 6ft length", Quantity = 18, UnitPrice = 52.00m, CategoryId = catRawMaterials.Id, WarehouseId = whMain.Id, ReorderLevel = 8, TenantId = tenantId },
                new InventoryItem { SKU = "PVC-PPE-032", Name = "PVC Pipe 2in Schedule 40", Description = "10ft length, white, bell end", Quantity = 90, UnitPrice = 8.75m, CategoryId = catRawMaterials.Id, WarehouseId = whOverflow.Id, ReorderLevel = 25, TenantId = tenantId },
                new InventoryItem { SKU = "RBR-GSK-033", Name = "Neoprene Gasket Sheet", Description = "12x12 inch, 1/8in thick, 60A durometer", Quantity = 2, UnitPrice = 24.00m, CategoryId = catRawMaterials.Id, WarehouseId = whCold.Id, ReorderLevel = 10, TenantId = tenantId }, // BELOW REORDER
                new InventoryItem { SKU = "FBR-GLS-034", Name = "Fiberglass Cloth 50in", Description = "6oz E-glass, plain weave, per yard", Quantity = 42, UnitPrice = 11.50m, CategoryId = catRawMaterials.Id, WarehouseId = whHazmat.Id, ReorderLevel = 15, TenantId = tenantId },

                // Safety Equipment (5 items)
                new InventoryItem { SKU = "PPE-HLM-040", Name = "Hard Hat Type II", Description = "Vented, ratchet suspension, ANSI Z89.1 compliant", Quantity = 65, UnitPrice = 28.99m, CategoryId = catSafety.Id, WarehouseId = whMain.Id, ReorderLevel = 20, TenantId = tenantId },
                new InventoryItem { SKU = "PPE-GLV-041", Name = "Nitrile Gloves Box (L)", Description = "Powder-free, 5mil, 100 gloves per box", Quantity = 48, UnitPrice = 12.50m, CategoryId = catSafety.Id, WarehouseId = whMain.Id, ReorderLevel = 15, TenantId = tenantId },
                new InventoryItem { SKU = "PPE-RSP-042", Name = "N95 Respirator 20-Pack", Description = "NIOSH-approved N95 particulate respirator", Quantity = 5, UnitPrice = 34.00m, CategoryId = catSafety.Id, WarehouseId = whCold.Id, ReorderLevel = 12, TenantId = tenantId }, // BELOW REORDER
                new InventoryItem { SKU = "SAF-EXT-043", Name = "Fire Extinguisher 10lb ABC", Description = "Rechargeable dry chemical, wall bracket included", Quantity = 14, UnitPrice = 58.00m, CategoryId = catSafety.Id, WarehouseId = whHazmat.Id, ReorderLevel = 6, TenantId = tenantId },
                new InventoryItem { SKU = "SAF-KIT-044", Name = "First Aid Kit 100-Person", Description = "OSHA-compliant, metal cabinet, wall-mount", Quantity = 7, UnitPrice = 89.99m, CategoryId = catSafety.Id, WarehouseId = whMain.Id, ReorderLevel = 3, TenantId = tenantId },

                // Lighting & Electrical (5 items)
                new InventoryItem { SKU = "LED-PNL-001", Name = "LED Panel Light 2x4ft 50W", Description = "4000K flat panel, 6250 lumens, DLC listed", Quantity = 36, UnitPrice = 72.00m, CategoryId = catLighting.Id, WarehouseId = whOverflow.Id, ReorderLevel = 10, TenantId = tenantId },
                new InventoryItem { SKU = "LED-HBY-002", Name = "LED High Bay 200W", Description = "5000K UFO high bay, 30000lm, IP65, 120-277V", Quantity = 10, UnitPrice = 145.00m, CategoryId = catLighting.Id, WarehouseId = whMain.Id, ReorderLevel = 4, TenantId = tenantId },
                new InventoryItem { SKU = "WRE-ROM-003", Name = "14/2 Romex Wire 250ft", Description = "NM-B solid copper, white jacket, with ground", Quantity = 15, UnitPrice = 98.50m, CategoryId = catLighting.Id, WarehouseId = whMain.Id, ReorderLevel = 5, TenantId = tenantId },
                new InventoryItem { SKU = "CDT-EMT-004", Name = "EMT Conduit 3/4in 10ft", Description = "Galvanized steel electrical metallic tubing", Quantity = 80, UnitPrice = 6.90m, CategoryId = catLighting.Id, WarehouseId = whOverflow.Id, ReorderLevel = 20, TenantId = tenantId },
                new InventoryItem { SKU = "BRK-CIR-005", Name = "Circuit Breaker 20A SP", Description = "Plug-in type, 120/240V, 10kAIC", Quantity = 24, UnitPrice = 9.75m, CategoryId = catLighting.Id, WarehouseId = whHazmat.Id, ReorderLevel = 8, TenantId = tenantId }
            };
            foreach (var item in items) item.CreatedAt = item.UpdatedAt = now.AddDays(-60);
            context.InventoryItems.AddRange(items);
            await context.SaveChangesAsync();

            // Purchase Orders (6 orders in various statuses)
            var orders = new[]
            {
                new PurchaseOrder
                {
                    SupplierId = suppliers[0].Id, // Acme Industrial
                    OrderDate = now.AddDays(-14),
                    ExpectedDeliveryDate = now.AddDays(-8),
                    DeliveredDate = now.AddDays(-9),
                    Status = PurchaseOrderStatus.Delivered,
                    TenantId = tenantId,
                    Items = new List<PurchaseOrderItem>
                    {
                        new PurchaseOrderItem { InventoryItemId = items[6].Id, Quantity = 600, UnitPrice = 0.18m }, // M8 Hex Bolts
                        new PurchaseOrderItem { InventoryItemId = items[10].Id, Quantity = 200, UnitPrice = 2.15m }, // L-Brackets
                        new PurchaseOrderItem { InventoryItemId = items[7].Id, Quantity = 500, UnitPrice = 0.08m }  // M8 Nuts
                    }
                },
                new PurchaseOrder
                {
                    SupplierId = suppliers[1].Id, // Pacific Metals
                    OrderDate = now.AddDays(-7),
                    Status = PurchaseOrderStatus.Shipped,
                    TenantId = tenantId,
                    Items = new List<PurchaseOrderItem>
                    {
                        new PurchaseOrderItem { InventoryItemId = items[17].Id, Quantity = 15, UnitPrice = 145.00m }, // Aluminum Sheets
                        new PurchaseOrderItem { InventoryItemId = items[18].Id, Quantity = 12, UnitPrice = 52.00m }   // Steel Round Bar
                    }
                },
                new PurchaseOrder
                {
                    SupplierId = suppliers[2].Id, // Bright Star
                    OrderDate = now.AddDays(-5),
                    Status = PurchaseOrderStatus.Approved,
                    TenantId = tenantId,
                    Items = new List<PurchaseOrderItem>
                    {
                        new PurchaseOrderItem { InventoryItemId = items[27].Id, Quantity = 24, UnitPrice = 72.00m },  // LED Panels
                        new PurchaseOrderItem { InventoryItemId = items[28].Id, Quantity = 8, UnitPrice = 145.00m },   // LED High Bay
                        new PurchaseOrderItem { InventoryItemId = items[30].Id, Quantity = 50, UnitPrice = 6.90m }     // EMT Conduit
                    }
                },
                new PurchaseOrder
                {
                    SupplierId = suppliers[3].Id, // SafeGuard
                    OrderDate = now.AddDays(-2),
                    Status = PurchaseOrderStatus.Pending,
                    TenantId = tenantId,
                    Items = new List<PurchaseOrderItem>
                    {
                        new PurchaseOrderItem { InventoryItemId = items[24].Id, Quantity = 25, UnitPrice = 34.00m },   // N95 Respirators
                        new PurchaseOrderItem { InventoryItemId = items[22].Id, Quantity = 30, UnitPrice = 28.99m },   // Hard Hats
                        new PurchaseOrderItem { InventoryItemId = items[23].Id, Quantity = 40, UnitPrice = 12.50m }    // Nitrile Gloves
                    }
                },
                new PurchaseOrder
                {
                    SupplierId = suppliers[4].Id, // PackRight
                    OrderDate = now.AddDays(-1),
                    Status = PurchaseOrderStatus.Pending,
                    TenantId = tenantId,
                    Items = new List<PurchaseOrderItem>
                    {
                        new PurchaseOrderItem { InventoryItemId = items[12].Id, Quantity = 500, UnitPrice = 1.85m },   // Corrugated Boxes
                        new PurchaseOrderItem { InventoryItemId = items[13].Id, Quantity = 72, UnitPrice = 3.20m },    // Packing Tape
                        new PurchaseOrderItem { InventoryItemId = items[15].Id, Quantity = 30, UnitPrice = 18.00m }    // Wooden Pallets
                    }
                },
                new PurchaseOrder
                {
                    SupplierId = suppliers[0].Id, // Acme Industrial
                    OrderDate = now.AddDays(-21),
                    ExpectedDeliveryDate = now.AddDays(-14),
                    DeliveredDate = now.AddDays(-13),
                    Status = PurchaseOrderStatus.Delivered,
                    TenantId = tenantId,
                    Items = new List<PurchaseOrderItem>
                    {
                        new PurchaseOrderItem { InventoryItemId = items[4].Id, Quantity = 40, UnitPrice = 18.90m }  // SSR Relays
                    }
                }
            };
            foreach (var order in orders) order.TotalAmount = order.Items.Sum(line => line.Quantity * line.UnitPrice);
            context.PurchaseOrders.AddRange(orders.OrderBy(order => order.OrderDate)); // Numbered by date.
            await context.SaveChangesAsync();

            // Stock movements over the last two weeks, oldest first. An adjustment holds the quantity that was counted.
            StockMovement Move(double daysAgo, string type, InventoryItem item, int quantity, string reason)
            {
                item.UpdatedAt = now.AddDays(-daysAgo);
                return new StockMovement
                {
                    InventoryItemId = item.Id, Type = type, Quantity = quantity, Reason = reason,
                    Timestamp = item.UpdatedAt, TenantId = tenantId
                };
            }
            static string Received(PurchaseOrder order) => PurchaseOrderService.ReceivedReason(order.Id);
            var movements = new[]
            {
                Move(13, "IN", items[4], 40, Received(orders[5])),
                Move(12.6, "OUT", items[0], 5, "Order fulfillment #4521 - Meridian Robotics"),
                Move(12.2, "OUT", items[4], 44, "Order fulfillment #4522 - Atlas Construction"),
                Move(11.5, "OUT", items[12], 120, "Order fulfillment #4523 - Pinnacle Logistics"),
                Move(10.8, "OUT", items[22], 10, "Order fulfillment #4524 - site crew deployment"),
                Move(10.1, "OUT", items[1], 30, "Order fulfillment #4525 - ThermoSys Inc"),
                Move(9, "IN", items[6], 600, Received(orders[0])),
                Move(9, "IN", items[10], 200, Received(orders[0])),
                Move(9, "IN", items[7], 500, Received(orders[0])),
                Move(8.4, "ADJUSTMENT", items[8], 4500, "Cycle count - 50 more than recorded, found in aisle B7"),
                Move(8, "ADJUSTMENT", items[14], 28, "Cycle count - 3 damaged rolls removed"),
                Move(7.6, "ADJUSTMENT", items[20], 7, "Cycle count - miscount corrected"),
                Move(6.7, "OUT", items[2], 320, "Transfer OUT to Overflow Storage B - rebalance"),
                Move(6.7, "IN", items[2], 320, "Transfer IN from Main Distribution Center - rebalance"),
                Move(6.1, "OUT", items[6], 300, "Order fulfillment #4527 - Atlas Construction"),
                Move(5.5, "IN", items[3], 4, "Return from QA hold - units passed retest"),
                Move(5.2, "IN", items[25], 3, "Return from field - unopened units from job site #78"),
                Move(4.4, "OUT", items[17], 8, "Order fulfillment #4530 - Apex Fabrication"),
                Move(3.6, "OUT", items[27], 12, "Order fulfillment #4531 - warehouse retrofit project"),
                Move(3.1, "OUT", items[13], 24, "Order fulfillment #4532 - shipping dept replenish"),
                Move(2.5, "OUT", items[23], 12, "Order fulfillment #4533 - cleanroom restock"),
                Move(1.8, "IN", items[29], 6, "Spot buy received - urgent Romex restock"),
                Move(1.4, "IN", items[16], 10, "Vendor sample - PackRight new label stock"),
                Move(0.9, "ADJUSTMENT", items[9], 8, "2 spools damaged in transit, written off - incident IR-041"),
                Move(0.4, "ADJUSTMENT", items[20], 2, "Cycle count - 5 gaskets degraded in storage"),
                Move(0.1, "OUT", items[11], 15, "Order fulfillment #4538 - maintenance dept")
            };
            context.StockMovements.AddRange(movements);
            await context.SaveChangesAsync();
        }
    }
}
