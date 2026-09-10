# RAZZO RISTI Hospitality UI/UX Redesign

## Goal
Polish the existing production frontend into one warm, premium, medium-density hospitality workspace while preserving routes, authentication, permissions, API contracts, and business logic.

## Selected direction
- **Visual system:** Olive & Harbor (`#3D563F`, `#356A78`, `#F4F3EF`, `#FFFFFF`, `#252E2B`) with semantic success, warning, danger, and information roles.
- **Typography:** Outfit headings and Figtree interface text.
- **Structure:** Contextual persistent sidebar, compact top context bar, clear page action zone, and concierge-style operational sequencing.
- **Motion:** restrained 160–220ms feedback with reduced-motion support.

## Implementation phases
1. **Design foundations**
   - Rebuild global tokens for the selected palette, typography, radii, shadows, focus rings, density, and motion.
   - Standardize buttons, inputs, selects, badges, cards, tables, dialogs, skeletons, empty states, and error states.
2. **Application shell**
   - Refine brand hierarchy for RAZZO RISTI HOSPITALITY and LUX CORE SUITE.
   - Polish the persistent sidebar, active and nested states, property context, search, notifications, profile, mobile drawer, breadcrumbs, and main content width.
   - Preserve sidebar scroll and expansion state.
3. **Operational dashboard**
   - Apply the Concierge Day Flow hierarchy to the real API-backed dashboard: compact KPIs, today’s operations, revenue, room status, arrivals, alerts, and activity.
4. **High-priority operations**
   - Polish Front Desk and Rooms first, including natural room ordering, clear status presentation, quick actions, responsive layouts, and sectional dialogs.
   - Continue through Restaurant/POS and remaining business units using the same reusable patterns.
5. **System-wide consistency pass**
   - Migrate repeated page headers, loading states, empty states, status badges, data layouts, forms, and dialogs incrementally across routes.
   - Polish the guest portal with warmer, more visual variants of the same system.
6. **Validation**
   - Check representative routes at desktop, tablet, and mobile widths.
   - Verify keyboard focus, contrast, overflow, dialog scrolling, loading/error/empty states, and unchanged data interactions.

## Technical approach
- Keep TanStack route IDs and URLs unchanged.
- Keep all existing API functions, queries, mutations, validation, authorization, and property/business-unit context intact.
- Prefer high-leverage shared-component changes, followed by focused page migrations.
- Do not add mock records or alter backend/database behavior.
- Roll out in reviewable phases because the frontend contains more than 200 routes.
