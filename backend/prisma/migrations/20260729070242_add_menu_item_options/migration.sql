-- AlterTable
-- Added nullable first, backfilled from each row's menu item's current
-- price (the best available estimate for historical rows, which never had
-- a real snapshot), then locked to NOT NULL — a plain NOT NULL add would
-- fail outright on any existing kitchen_order_items rows.
ALTER TABLE "kitchen_order_items" ADD COLUMN     "unitPrice" DECIMAL(10,2);

UPDATE "kitchen_order_items" koi
SET "unitPrice" = mi."price"
FROM "menu_items" mi
WHERE mi."id" = koi."menuItemId";

ALTER TABLE "kitchen_order_items" ALTER COLUMN "unitPrice" SET NOT NULL;

-- CreateTable
CREATE TABLE "menu_item_option_groups" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "minSelect" INTEGER NOT NULL DEFAULT 0,
    "maxSelect" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "menu_item_option_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_item_options" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceDelta" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "menu_item_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kitchen_order_item_options" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kitchenOrderItemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceDelta" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "kitchen_order_item_options_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "menu_item_option_groups_tenantId_idx" ON "menu_item_option_groups"("tenantId");

-- CreateIndex
CREATE INDEX "menu_item_options_tenantId_idx" ON "menu_item_options"("tenantId");

-- CreateIndex
CREATE INDEX "kitchen_order_item_options_tenantId_idx" ON "kitchen_order_item_options"("tenantId");

-- AddForeignKey
ALTER TABLE "menu_item_option_groups" ADD CONSTRAINT "menu_item_option_groups_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "menu_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_item_options" ADD CONSTRAINT "menu_item_options_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "menu_item_option_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kitchen_order_item_options" ADD CONSTRAINT "kitchen_order_item_options_kitchenOrderItemId_fkey" FOREIGN KEY ("kitchenOrderItemId") REFERENCES "kitchen_order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

