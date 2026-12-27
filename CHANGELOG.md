# Changelog

## [Unreleased] - 2026-12

### Added
- The stock as stacks of drawn goods on one floor, with one line for the reorder level. Take units, order and receive them there
- Floors with more than 40 products show what is low, the tightest and what is on order, and keep the rest in one block that opens
- Transfers between warehouses: drag a stack to another building, or choose it from a list
- Purchase orders on a rail, movable by dragging or with a button. An open order has its own address
- Items: filters for warehouse, category and low stock, sorting, and changing a count in place
- Starting in the browser with saved sample data while the server wakes up
- Alerts and the live state on every page
- A pull on a stack can be undone, Escape gives it up, and on a phone a finger rests on the handle first
- The drawers of items and orders show what is on order and have the next step
- A password can be shown while it is typed, menus and drawers keep the keyboard focus, and icon buttons have names

### Changed
- All pages have one new look, in a light and a dark theme. The light one is the default
- Items show the scarcest first
- The suggested order brings a product to twice its reorder level, on the floor and in Low Stock Actions
- A building with more than fits says "Over capacity" and gives the numbers
- The Dashboard's movement table and activity feed are one roll. The heatmap and the warehouse list are one plan that also shows the goods
- PDF exports are ink on white

### Fixed
- A typed count that is not a whole number is refused instead of changed
- An order that is pressed twice is placed once, and a key that stays down is one press
- Undo waits until its change was saved, and sends nothing back when it was not
- The page reads less after its own changes, so steady use stays under the limit of the API
- A supplier can be saved without an e-mail address or a phone number
- A page that did not load without a connection opens when it is back
- A dashboard layout that was saved without anyone arranging it gives way to the new one
- Signed-in users no longer see the sign-in page
- A file that is not a CSV is refused with a reason instead of silently

## [Unreleased] - 2026-03

### Added
- Architecture decisions documentation in README
- Known issues and roadmap section
- CONTRIBUTING.md with development and testing guide
- GitHub issue and PR templates
- Quick-start guide with common setup issues
- Validation edge case tests for CSV import

### Changed
- Updated EF Core packages to latest patch versions
- Improved validation error responses with detailed field-level errors

### Fixed
- CSV import validation now rejects rows with negative quantities
- Controller returns structured error response instead of generic 500
