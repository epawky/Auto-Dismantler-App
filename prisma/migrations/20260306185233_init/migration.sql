-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventorySync" (
    "id" TEXT NOT NULL,
    "shopifyProductId" TEXT NOT NULL,
    "odooProductId" TEXT,
    "lastSyncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "syncStatus" TEXT NOT NULL DEFAULT 'pending',
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventorySync_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OdooSettings" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "odooUrl" TEXT NOT NULL,
    "odooDb" TEXT NOT NULL,
    "odooUser" TEXT NOT NULL,
    "odooApiKey" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OdooSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MiniPart" (
    "id" TEXT NOT NULL,
    "articleNo" TEXT NOT NULL,
    "brandName" TEXT,
    "brandId" INTEGER,
    "articleId" INTEGER,
    "description" TEXT,
    "genericArticle" TEXT,
    "oemNumbers" TEXT[],
    "crossReferences" TEXT[],
    "imageUrl" TEXT,
    "rawData" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MiniPart_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OdooSettings_shop_key" ON "OdooSettings"("shop");

-- CreateIndex
CREATE UNIQUE INDEX "MiniPart_articleNo_key" ON "MiniPart"("articleNo");

-- CreateIndex
CREATE INDEX "MiniPart_brandName_idx" ON "MiniPart"("brandName");

-- CreateIndex
CREATE INDEX "MiniPart_description_idx" ON "MiniPart"("description");
