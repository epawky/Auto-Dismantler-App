/**
 * Main landing page - Single page navigation site
 * Works standalone without Shopify authentication
 * Horizontal navigation bar with dropdown menus
 */

import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import { useState, useCallback, useEffect, useRef } from "react";
import {
  AppProvider,
  Page,
  Layout,
  Card,
  Text,
  BlockStack,
  InlineGrid,
  Button,
  Box,
  InlineStack,
  Divider,
  Banner,
  Badge,
  ProgressBar,
  Spinner,
  Modal,
  TextField,
  Select,
  FormLayout,
  DataTable,
  Link,
} from "@shopify/polaris";
import {
  SearchIcon,
  ProductIcon,
  ClockIcon,
  CheckCircleIcon,
  CameraIcon,
} from "@shopify/polaris-icons";
import polarisStyles from "@shopify/polaris/build/esm/styles.css?url";
import prisma from "../db.server";

// CSS for the horizontal navigation with hover dropdowns
const navStyles = `
  .top-nav {
    background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%);
    padding: 0;
    position: sticky;
    top: 0;
    z-index: 1000;
    box-shadow: 0 2px 8px rgba(0,0,0,0.15);
  }

  .nav-container {
    max-width: 1400px;
    margin: 0 auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 24px;
  }

  .nav-brand {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 16px 0;
  }

  .nav-brand h1 {
    color: #fff;
    font-size: 20px;
    font-weight: 700;
    margin: 0;
    letter-spacing: -0.5px;
  }

  .nav-brand .brand-icon {
    width: 36px;
    height: 36px;
    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
    border-radius: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 18px;
  }

  .nav-menu {
    display: flex;
    list-style: none;
    margin: 0;
    padding: 0;
    gap: 4px;
  }

  .nav-item {
    position: relative;
  }

  .nav-link {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 20px 18px;
    color: rgba(255,255,255,0.85);
    text-decoration: none;
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.2s ease;
    border-bottom: 3px solid transparent;
  }

  .nav-link:hover {
    color: #fff;
    background: rgba(255,255,255,0.08);
  }

  .nav-item:hover .nav-link {
    border-bottom-color: #667eea;
  }

  .nav-link .arrow {
    font-size: 10px;
    transition: transform 0.2s ease;
  }

  .nav-item:hover .nav-link .arrow {
    transform: rotate(180deg);
  }

  .dropdown {
    position: absolute;
    top: 100%;
    left: 0;
    min-width: 220px;
    background: #fff;
    border-radius: 8px;
    box-shadow: 0 10px 40px rgba(0,0,0,0.15);
    opacity: 0;
    visibility: hidden;
    transform: translateY(10px);
    transition: all 0.2s ease;
    z-index: 1001;
    overflow: hidden;
  }

  .nav-item:hover .dropdown {
    opacity: 1;
    visibility: visible;
    transform: translateY(0);
  }

  .dropdown-item {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 16px;
    color: #333;
    text-decoration: none;
    font-size: 14px;
    cursor: pointer;
    transition: all 0.15s ease;
    border-left: 3px solid transparent;
  }

  .dropdown-item:hover {
    background: #f8f9fa;
    color: #667eea;
    border-left-color: #667eea;
  }

  .dropdown-item .icon {
    width: 20px;
    text-align: center;
    font-size: 16px;
  }

  .dropdown-item .label {
    flex: 1;
  }

  .dropdown-item .badge {
    background: #667eea;
    color: #fff;
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 10px;
    font-weight: 600;
  }

  .dropdown-divider {
    height: 1px;
    background: #eee;
    margin: 4px 0;
  }

  .dropdown-header {
    padding: 8px 16px;
    font-size: 11px;
    font-weight: 600;
    color: #999;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .main-content {
    background: #f6f6f7;
    min-height: calc(100vh - 64px);
  }

  .content-container {
    max-width: 1400px;
    margin: 0 auto;
    padding: 24px;
  }
`;

// Menu structure definition
const menuStructure = {
  vehicles: {
    label: "Vehicles",
    icon: "🚗",
    items: [
      { icon: "➕", label: "New Vehicle Intake", action: "newVehicle" },
      { icon: "📋", label: "All Vehicles", action: "allVehicles" },
      { icon: "🔍", label: "Search by VIN", action: "searchVin" },
      { divider: true },
      { header: "Status" },
      { icon: "📥", label: "Arrived", action: "vehiclesArrived", badge: "3" },
      { icon: "🔎", label: "Pending Inspection", action: "vehiclesPendingInspection" },
      { icon: "✅", label: "Inspected", action: "vehiclesInspected" },
      { icon: "🔧", label: "Dismantling", action: "vehiclesDismantling" },
      { icon: "📦", label: "Parts Listed", action: "vehiclesPartsListed" },
      { icon: "🏁", label: "Closed", action: "vehiclesClosed" },
    ],
  },
  parts: {
    label: "Parts",
    icon: "🔩",
    items: [
      { icon: "📦", label: "All Parts", action: "allParts" },
      { icon: "🆕", label: "Recently Harvested", action: "recentParts" },
      { divider: true },
      { header: "By Status" },
      { icon: "⏳", label: "Pending Sync", action: "partsPendingSync" },
      { icon: "🤖", label: "AI Generated", action: "partsAiGenerated" },
      { icon: "👀", label: "Pending Review", action: "partsPendingReview" },
      { icon: "✅", label: "Ready to Publish", action: "partsReady" },
      { icon: "🌐", label: "Published", action: "partsPublished" },
      { divider: true },
      { icon: "🏷️", label: "Generate Listings", action: "generateListings" },
    ],
  },
  inventory: {
    label: "Inventory",
    icon: "📊",
    items: [
      { icon: "📈", label: "Dashboard", action: "dashboard" },
      { icon: "📦", label: "Stock Levels", action: "stockLevels" },
      { icon: "📍", label: "Locations", action: "locations" },
      { divider: true },
      { header: "Sync" },
      { icon: "🔄", label: "Sync from Odoo", action: "syncOdoo" },
      { icon: "📤", label: "Push to Shopify", action: "pushShopify" },
      { icon: "📜", label: "Sync History", action: "syncHistory" },
    ],
  },
  sales: {
    label: "Sales",
    icon: "💰",
    items: [
      { icon: "🛒", label: "Orders", action: "orders" },
      { icon: "📦", label: "Fulfillment", action: "fulfillment" },
      { icon: "↩️", label: "Returns", action: "returns" },
      { divider: true },
      { header: "Reports" },
      { icon: "📊", label: "Sales Report", action: "salesReport" },
      { icon: "📈", label: "Performance", action: "performance" },
      { icon: "💵", label: "Revenue", action: "revenue" },
    ],
  },
  settings: {
    label: "Settings",
    icon: "⚙️",
    items: [
      { icon: "🔗", label: "Odoo Connection", action: "odooSettings" },
      { icon: "🛍️", label: "Shopify Settings", action: "shopifySettings" },
      { icon: "🤖", label: "AI Configuration", action: "aiSettings" },
      { icon: "🔑", label: "VIN Decoder API", action: "vinSettings" },
      { divider: true },
      { icon: "👤", label: "User Preferences", action: "userPrefs" },
      { icon: "📧", label: "Notifications", action: "notifications" },
    ],
  },
};

export const links = () => [{ rel: "stylesheet", href: polarisStyles }];

export const loader = async ({ request }: LoaderFunctionArgs) => {
  try {
    // Fetch stats from the database without requiring Shopify auth
    const [
      totalProjections,
      pendingReview,
      readyToPublish,
      published,
      pendingSync,
      aiGenerated,
    ] = await Promise.all([
      prisma.usedPartProjection.count(),
      prisma.usedPartProjection.count({
        where: { aiReadyForReview: true, aiListingStatus: "pending_review" },
      }),
      prisma.usedPartProjection.count({
        where: { syncStatus: "ready" },
      }),
      prisma.usedPartProjection.count({
        where: { isListed: true },
      }),
      prisma.usedPartProjection.count({
        where: { syncStatus: "pending" },
      }),
      prisma.usedPartProjection.count({
        where: { aiListingStatus: "generated" },
      }),
    ]);

    // Get recent sync runs
    const recentSyncRuns = await prisma.syncRun.findMany({
      orderBy: { startedAt: "desc" },
      take: 5,
      select: {
        id: true,
        runType: true,
        status: true,
        startedAt: true,
        finishedAt: true,
      },
    });

    return json({
      stats: {
        totalProjections,
        pendingReview,
        readyToPublish,
        published,
        pendingSync,
        aiGenerated,
      },
      recentSyncRuns,
      error: null,
    });
  } catch (error) {
    console.error("Error loading stats:", error);
    return json({
      stats: {
        totalProjections: 0,
        pendingReview: 0,
        readyToPublish: 0,
        published: 0,
        pendingSync: 0,
        aiGenerated: 0,
      },
      recentSyncRuns: [],
      error: "Unable to load data. Database may not be connected.",
    });
  }
};

// Vehicle Intake Form - supports both Quick and Full modes
interface VehicleFormData {
  // === REQUIRED (Quick Form) ===
  vin: string;
  donorId: string;
  yardLocation: string;
  arrivalDate: string;

  // === AUTO-FILLED FROM VIN ===
  year: string;
  model: string;
  trim: string;
  engine: string;
  generation: string; // platform code

  // === OPTIONAL (Quick Form) ===
  exteriorColor: string;
  exteriorColorCode: string;
  mileage: string;
  purchasePrice: string;
  damageNotes: string;

  // === FULL FORM ADDITIONAL FIELDS ===
  // Identification
  stockNumber: string;
  licensePlate: string;

  // Vehicle Specs
  engineCode: string;        // N14, N18, B48, etc.
  transmissionType: string;  // Manual, Automatic, DCT
  bodyStyle: string;         // Hardtop, Convertible, Clubman, etc.
  interiorColor: string;
  interiorColorCode: string;

  // Acquisition
  vendor: string;
  vehicleSource: string;     // Auction, Trade-in, Insurance, Private
  vehicleSourceDetails: string;
  titleStatus: string;       // Clean, Salvage, Rebuilt, Parts Only

  // Location
  yardRow: string;
  yardSlot: string;

  // Condition
  vehicleCondition: string;  // Overall condition notes
  notes: string;             // General notes
}

const initialFormData: VehicleFormData = {
  // Required
  vin: "",
  donorId: "",
  yardLocation: "",
  arrivalDate: new Date().toISOString().split("T")[0],
  // Auto-filled
  year: "",
  model: "",
  trim: "",
  engine: "",
  generation: "",
  // Optional (Quick)
  exteriorColor: "",
  exteriorColorCode: "",
  mileage: "",
  purchasePrice: "",
  damageNotes: "",
  // Full form fields
  stockNumber: "",
  licensePlate: "",
  engineCode: "",
  transmissionType: "",
  bodyStyle: "",
  interiorColor: "",
  interiorColorCode: "",
  vendor: "",
  vehicleSource: "",
  vehicleSourceDetails: "",
  titleStatus: "",
  yardRow: "",
  yardSlot: "",
  vehicleCondition: "",
  notes: "",
};

// Color option interface
interface ColorOption {
  id: string;
  code: string;
  name: string;
  hexCode: string | null;
  isMetallic: boolean;
}

// Platform codes for Mini vehicles
const platformOptions = [
  { label: "Select Platform", value: "" },
  { label: "R50 (2002-2006 Hardtop)", value: "R50" },
  { label: "R52 (2005-2008 Convertible)", value: "R52" },
  { label: "R53 (2002-2006 Cooper S)", value: "R53" },
  { label: "R55 (2008-2014 Clubman)", value: "R55" },
  { label: "R56 (2007-2013 Hardtop)", value: "R56" },
  { label: "R57 (2009-2015 Convertible)", value: "R57" },
  { label: "R58 (2012-2015 Coupe)", value: "R58" },
  { label: "R59 (2012-2015 Roadster)", value: "R59" },
  { label: "R60 (2011-2016 Countryman)", value: "R60" },
  { label: "R61 (2013-2016 Paceman)", value: "R61" },
  { label: "F54 (2016+ Clubman)", value: "F54" },
  { label: "F55 (2014+ 4-Door)", value: "F55" },
  { label: "F56 (2014+ Hardtop)", value: "F56" },
  { label: "F57 (2016+ Convertible)", value: "F57" },
  { label: "F60 (2017+ Countryman)", value: "F60" },
];

// Model options - must match Odoo x_model selection values exactly
const modelOptions = [
  { label: "Select Model", value: "" },
  { label: "Cooper", value: "cooper" },
  { label: "Cooper S", value: "cooper_s" },
  { label: "Cooper SE", value: "cooper_se" },
  { label: "John Cooper Works", value: "jcw" },
  { label: "One", value: "one" },
  { label: "Clubman", value: "clubman" },
  { label: "Countryman", value: "countryman" },
  { label: "Paceman", value: "paceman" },
  { label: "Coupe", value: "coupe" },
  { label: "Roadster", value: "roadster" },
];

// Engine code options for Mini
const engineCodeOptions = [
  { label: "Select Engine Code", value: "" },
  { label: "N12 - 1.6L NA", value: "N12" },
  { label: "N14 - 1.6L Turbo", value: "N14" },
  { label: "N16 - 1.6L NA", value: "N16" },
  { label: "N18 - 1.6L Turbo", value: "N18" },
  { label: "B38 - 1.5L 3-cyl Turbo", value: "B38" },
  { label: "B46 - 2.0L Turbo", value: "B46" },
  { label: "B48 - 2.0L Turbo", value: "B48" },
  { label: "W10 - 1.6L NA (Gen 1)", value: "W10" },
  { label: "W11 - 1.6L Supercharged (Gen 1)", value: "W11" },
];

// Transmission options - must match Odoo x_transmission_type selection values exactly
const transmissionOptions = [
  { label: "Select Transmission", value: "" },
  { label: "6-Speed Manual", value: "6mt" },
  { label: "5-Speed Manual", value: "5mt" },
  { label: "6-Speed Automatic", value: "6at" },
  { label: "8-Speed Automatic", value: "8at" },
  { label: "CVT", value: "cvt" },
];

// Body style options - must match Odoo x_body_style selection values exactly
const bodyStyleOptions = [
  { label: "Select Body Style", value: "" },
  { label: "Hatchback (2dr/4dr)", value: "hatch" },
  { label: "Convertible", value: "convertible" },
  { label: "Clubman", value: "clubman" },
  { label: "Countryman", value: "countryman" },
  { label: "Coupe", value: "coupe" },
  { label: "Roadster", value: "roadster" },
  { label: "Paceman", value: "paceman" },
];

// Vehicle source options - must match Odoo x_vehicle_source selection values exactly
const vehicleSourceOptions = [
  { label: "Select Source", value: "" },
  { label: "Auction", value: "auction" },
  { label: "Insurance Company", value: "insurance" },
  { label: "Dealer Trade", value: "dealer" },
  { label: "Private Sale", value: "private" },
  { label: "Tow-In", value: "tow" },
  { label: "Trade-In", value: "trade" },
  { label: "Repossession", value: "repo" },
  { label: "Donation", value: "donation" },
  { label: "Other", value: "other" },
];

// Title status options - must match Odoo x_title_status selection values exactly
const titleStatusOptions = [
  { label: "Select Title Status", value: "" },
  { label: "Clean", value: "clean" },
  { label: "Salvage", value: "salvage" },
  { label: "Rebuilt", value: "rebuilt" },
  { label: "Parts Only", value: "parts_only" },
  { label: "No Title", value: "no_title" },
  { label: "Pending", value: "pending" },
];

export default function Index() {
  const { stats, recentSyncRuns, error } = useLoaderData<typeof loader>();
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // New Vehicle Intake Modal State
  const [vehicleModalOpen, setVehicleModalOpen] = useState(false);
  const [vehicleForm, setVehicleForm] = useState<VehicleFormData>(initialFormData);
  const [isDecodingVin, setIsDecodingVin] = useState(false);
  const [vinDecodeResult, setVinDecodeResult] = useState<any>(null);
  const [isSubmittingVehicle, setIsSubmittingVehicle] = useState(false);
  const [vehicleMessage, setVehicleMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // VIN Camera Scan State
  const [isScanningVin, setIsScanningVin] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Donor ID loading state
  const [isLoadingDonorId, setIsLoadingDonorId] = useState(false);

  // Full form toggle - false = Quick Intake, true = Full Intake
  const [isFullForm, setIsFullForm] = useState(false);

  // All Vehicles Modal State
  const [vehiclesListOpen, setVehiclesListOpen] = useState(false);
  const [vehiclesList, setVehiclesList] = useState<any[]>([]);
  const [isLoadingVehicles, setIsLoadingVehicles] = useState(false);
  const [vehiclesError, setVehiclesError] = useState<string | null>(null);
  const [vehiclesStatusFilter, setVehiclesStatusFilter] = useState<string | null>(null);

  // Vehicle workflow statuses
  const VEHICLE_STATUSES = [
    { value: "arrived", label: "Arrived" },
    { value: "inspection_pending", label: "Inspection Pending" },
    { value: "inspected", label: "Inspected" },
    { value: "dismantling", label: "Dismantling" },
    { value: "parts_listed", label: "Parts Listed" },
    { value: "closed", label: "Closed" },
  ];

  // Color options from database
  const [exteriorColors, setExteriorColors] = useState<ColorOption[]>([]);
  const [interiorColors, setInteriorColors] = useState<ColorOption[]>([]);
  const [colorsLoaded, setColorsLoaded] = useState(false);

  // Load colors on mount
  useEffect(() => {
    if (!colorsLoaded) {
      fetch("/api/colors")
        .then((res) => res.json())
        .then((data) => {
          if (data.success) {
            setExteriorColors(data.data.exterior || []);
            setInteriorColors(data.data.interior || []);
          }
          setColorsLoaded(true);
        })
        .catch(() => setColorsLoaded(true));
    }
  }, [colorsLoaded]);

  // Open/close vehicle modal - fetches next Donor ID from Odoo
  const openVehicleModal = useCallback(async () => {
    setVehicleModalOpen(true);
    setVehicleForm(initialFormData);
    setVinDecodeResult(null);
    setVehicleMessage(null);

    // Fetch next Donor ID from Odoo
    setIsLoadingDonorId(true);
    try {
      const response = await fetch("/api/fleet/next-id");
      const result = await response.json();
      if (result.nextId) {
        setVehicleForm(prev => ({ ...prev, donorId: result.nextId }));
      } else if (result.error) {
        setVehicleMessage({ type: "error", text: `Failed to get Donor ID: ${result.error}` });
      }
    } catch (err) {
      setVehicleMessage({ type: "error", text: "Failed to connect to Odoo for Donor ID" });
    } finally {
      setIsLoadingDonorId(false);
    }
  }, []);

  const closeVehicleModal = useCallback(() => {
    setVehicleModalOpen(false);
    setVehicleForm(initialFormData);
    setVinDecodeResult(null);
    setVehicleMessage(null);
  }, []);

  // Fetch all vehicles for the vehicles list modal
  const fetchVehicles = useCallback(async (status?: string | null) => {
    setIsLoadingVehicles(true);
    setVehiclesError(null);
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (status) {
        params.set("status", status);
      }
      const response = await fetch(`/api/vehicles?${params.toString()}`);
      const result = await response.json();
      if (result.error) {
        setVehiclesError(result.error);
      } else {
        setVehiclesList(result.vehicles || []);
      }
    } catch (err) {
      setVehiclesError("Failed to fetch vehicles");
    } finally {
      setIsLoadingVehicles(false);
    }
  }, []);

  // Open all vehicles modal
  const openVehiclesListModal = useCallback(() => {
    setVehiclesListOpen(true);
    setVehiclesStatusFilter(null);
    fetchVehicles(null);
  }, [fetchVehicles]);

  // Close all vehicles modal
  const closeVehiclesListModal = useCallback(() => {
    setVehiclesListOpen(false);
    setVehiclesList([]);
    setVehiclesError(null);
    setVehiclesStatusFilter(null);
  }, []);

  // Filter vehicles by status
  const handleStatusFilter = useCallback((status: string | null) => {
    setVehiclesStatusFilter(status);
    fetchVehicles(status);
  }, [fetchVehicles]);

  // Handle form field changes
  const handleFormChange = useCallback((field: keyof VehicleFormData) => (value: string) => {
    setVehicleForm(prev => ({ ...prev, [field]: value }));
  }, []);

  // Handle menu item clicks
  const handleMenuAction = useCallback((action: string) => {
    switch (action) {
      case "newVehicle":
        openVehicleModal();
        break;
      case "allVehicles":
        openVehiclesListModal();
        break;
      case "syncOdoo":
        handleBatchSync();
        break;
      default:
        console.log("Action:", action);
    }
  }, [openVehicleModal, openVehiclesListModal]);

  // Decode VIN
  const handleDecodeVin = useCallback(async () => {
    if (!vehicleForm.vin || vehicleForm.vin.length < 11) {
      setVehicleMessage({ type: "error", text: "Please enter a valid VIN (at least 11 characters)" });
      return;
    }

    setIsDecodingVin(true);
    setVehicleMessage(null);

    try {
      const response = await fetch(`/api/vin?vin=${encodeURIComponent(vehicleForm.vin)}`);
      const result = await response.json();

      if (result.error) {
        setVehicleMessage({ type: "error", text: result.error });
        return;
      }

      setVinDecodeResult(result);

      // Detect engine code based on year, displacement, and turbo info
      let detectedEngineCode = "";
      const year = parseInt(result.year) || 0;
      const engineDesc = (result.engine || "").toUpperCase();
      const displacement = parseFloat(result.displacementL) || 0;
      const hasTurbo = result.turbo === "Yes" || engineDesc.includes("TURBO");
      const hasSupercharger = engineDesc.includes("SUPERCHARG");

      // Check for direct engine code mentions first
      if (engineDesc.includes("N12")) detectedEngineCode = "N12";
      else if (engineDesc.includes("N14")) detectedEngineCode = "N14";
      else if (engineDesc.includes("N16")) detectedEngineCode = "N16";
      else if (engineDesc.includes("N18")) detectedEngineCode = "N18";
      else if (engineDesc.includes("B38")) detectedEngineCode = "B38";
      else if (engineDesc.includes("B46")) detectedEngineCode = "B46";
      else if (engineDesc.includes("B48")) detectedEngineCode = "B48";
      else if (engineDesc.includes("W10")) detectedEngineCode = "W10";
      else if (engineDesc.includes("W11")) detectedEngineCode = "W11";
      // Detect by year + displacement + forced induction
      else if (year >= 2002 && year <= 2006) {
        // Gen 1 (R50/R52/R53): W10 NA, W11 Supercharged
        if (hasSupercharger || engineDesc.includes("COOPER S")) {
          detectedEngineCode = "W11";
        } else {
          detectedEngineCode = "W10";
        }
      } else if (year >= 2007 && year <= 2013) {
        // Gen 2 (R56/R55/R57): N12/N16 NA, N14/N18 Turbo
        if (hasTurbo || engineDesc.includes("COOPER S")) {
          detectedEngineCode = year >= 2011 ? "N18" : "N14";
        } else {
          detectedEngineCode = year >= 2011 ? "N16" : "N12";
        }
      } else if (year >= 2014) {
        // Gen 3 (F56/F55/F54/F60): B38 1.5L 3cyl, B46/B48 2.0L
        if (displacement >= 1.9 || engineDesc.includes("2.0")) {
          detectedEngineCode = "B48";
        } else if (displacement >= 1.4 || engineDesc.includes("1.5")) {
          detectedEngineCode = "B38";
        } else if (hasTurbo) {
          detectedEngineCode = "B48"; // Default turbo to B48
        }
      }

      // Map VIN model/body to valid Odoo x_model values (lowercase)
      // Valid values: cooper, cooper_s, cooper_se, jcw, one, clubman, countryman, paceman, coupe, roadster
      let mappedModel = "";
      const vinModel = (result.model || "").toUpperCase();
      const vinBody = (result.bodyClass || "").toUpperCase();
      const vinTrim = (result.trim || result.series || "").toUpperCase();

      // Check for specific Mini models in the response
      if (vinModel.includes("COUNTRYMAN") || vinBody.includes("COUNTRYMAN")) {
        mappedModel = "countryman";
      } else if (vinModel.includes("CLUBMAN") || vinBody.includes("CLUBMAN")) {
        mappedModel = "clubman";
      } else if (vinModel.includes("PACEMAN") || vinBody.includes("PACEMAN")) {
        mappedModel = "paceman";
      } else if (vinModel.includes("ROADSTER") || vinBody.includes("ROADSTER")) {
        mappedModel = "roadster";
      } else if (vinModel.includes("COUPE") || vinBody.includes("COUPE")) {
        mappedModel = "coupe";
      } else if (vinModel.includes("CONVERTIBLE") || vinBody.includes("CONVERTIBLE")) {
        // Convertible is a body style, model is still Cooper/Cooper S
        if (vinTrim.includes("JCW") || vinTrim.includes("JOHN COOPER")) {
          mappedModel = "jcw";
        } else if (vinTrim.includes("COOPER S") || hasTurbo) {
          mappedModel = "cooper_s";
        } else {
          mappedModel = "cooper";
        }
      } else if (vinModel.includes("HARDTOP") || vinBody.includes("HARDTOP") || vinBody.includes("HATCHBACK")) {
        // Hardtop is body style - determine Cooper/Cooper S/JCW from trim
        if (vinTrim.includes("JCW") || vinTrim.includes("JOHN COOPER")) {
          mappedModel = "jcw";
        } else if (vinTrim.includes("COOPER S") || hasTurbo) {
          mappedModel = "cooper_s";
        } else if (vinTrim.includes("SE") || result.fuelType?.toUpperCase().includes("ELECTRIC")) {
          mappedModel = "cooper_se";
        } else {
          mappedModel = "cooper";
        }
      } else if (vinTrim.includes("JCW") || vinTrim.includes("JOHN COOPER")) {
        mappedModel = "jcw";
      } else if (vinTrim.includes("COOPER S")) {
        mappedModel = "cooper_s";
      } else if (vinTrim.includes("COOPER SE") || result.fuelType?.toUpperCase().includes("ELECTRIC")) {
        mappedModel = "cooper_se";
      } else if (vinTrim.includes("COOPER") || vinModel.includes("COOPER")) {
        mappedModel = hasTurbo ? "cooper_s" : "cooper";
      }

      // Map VIN body class to valid Odoo x_body_style selection values
      // Valid values: hatch, convertible, clubman, countryman, coupe, roadster, paceman
      let mappedBodyStyle = "";
      if (vinBody.includes("COUNTRYMAN")) {
        mappedBodyStyle = "countryman";
      } else if (vinBody.includes("CLUBMAN")) {
        mappedBodyStyle = "clubman";
      } else if (vinBody.includes("PACEMAN")) {
        mappedBodyStyle = "paceman";
      } else if (vinBody.includes("ROADSTER")) {
        mappedBodyStyle = "roadster";
      } else if (vinBody.includes("COUPE")) {
        mappedBodyStyle = "coupe";
      } else if (vinBody.includes("CONVERTIBLE") || vinBody.includes("CABRIOLET")) {
        mappedBodyStyle = "convertible";
      } else if (vinBody.includes("HATCHBACK") || vinBody.includes("LIFTBACK") || vinBody.includes("NOTCHBACK") || vinBody.includes("HARDTOP")) {
        // NHTSA returns "Hatchback/Liftback/Notchback" for hardtops - Odoo uses "hatch"
        mappedBodyStyle = "hatch";
      } else if (vinBody.includes("WAGON") || vinBody.includes("STATION")) {
        // Station wagon body style usually means Clubman or Countryman
        if (vinModel.includes("COUNTRYMAN")) {
          mappedBodyStyle = "countryman";
        } else {
          mappedBodyStyle = "clubman";
        }
      }

      // Auto-fill form fields from VIN decode
      setVehicleForm(prev => ({
        ...prev,
        year: result.year || prev.year,
        model: mappedModel || prev.model,
        trim: result.trim || result.series || prev.trim,
        engine: result.engine || prev.engine,
        engineCode: detectedEngineCode || prev.engineCode,
        generation: result.platformCode || prev.generation,
        exteriorColor: result.exteriorColor || prev.exteriorColor,
        exteriorColorCode: result.exteriorColorCode || prev.exteriorColorCode,
        // Also set body style if in full form (mapped to valid Odoo values)
        bodyStyle: mappedBodyStyle || prev.bodyStyle,
      }));

      setVehicleMessage({ type: "success", text: `VIN decoded: ${result.year} ${result.make} ${result.model}` });
    } catch (err) {
      setVehicleMessage({ type: "error", text: "Failed to decode VIN" });
    } finally {
      setIsDecodingVin(false);
    }
  }, [vehicleForm.vin]);

  // Trigger camera/file input for VIN scan
  const handleScanVinClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  // Process VIN image through OCR
  const handleVinImageCapture = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setIsScanningVin(true);
    setVehicleMessage(null);

    try {
      // Convert file to base64
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64 = reader.result as string;

        try {
          const response = await fetch("/api/vin-scan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ image: base64 }),
          });

          const result = await response.json();

          if (result.error) {
            setVehicleMessage({ type: "error", text: result.error });
          } else if (result.vin) {
            // Set the VIN and auto-decode
            setVehicleForm(prev => ({ ...prev, vin: result.vin }));
            setVehicleMessage({
              type: "success",
              text: `VIN scanned: ${result.vin}${result.confidence ? ` (${Math.round(result.confidence * 100)}% confidence)` : ""}`
            });

            // Auto-decode the scanned VIN after a brief delay
            setTimeout(() => {
              if (result.vin.length >= 11) {
                handleDecodeVin();
              }
            }, 500);
          } else {
            setVehicleMessage({ type: "error", text: "Could not detect VIN in image" });
          }
        } catch (err) {
          setVehicleMessage({ type: "error", text: "Failed to process VIN image" });
        } finally {
          setIsScanningVin(false);
        }
      };

      reader.onerror = () => {
        setVehicleMessage({ type: "error", text: "Failed to read image file" });
        setIsScanningVin(false);
      };

      reader.readAsDataURL(file);
    } catch (err) {
      setVehicleMessage({ type: "error", text: "Failed to process image" });
      setIsScanningVin(false);
    }

    // Reset file input so same file can be selected again
    event.target.value = "";
  }, [handleDecodeVin]);

  // Submit new vehicle
  const handleSubmitVehicle = useCallback(async () => {
    // Validate required fields
    if (!vehicleForm.vin) {
      setVehicleMessage({ type: "error", text: "VIN is required" });
      return;
    }
    if (!vehicleForm.donorId) {
      setVehicleMessage({ type: "error", text: "Donor ID not assigned - check Odoo connection" });
      return;
    }
    if (!vehicleForm.yardLocation) {
      setVehicleMessage({ type: "error", text: "Yard Location is required" });
      return;
    }

    setIsSubmittingVehicle(true);
    setVehicleMessage(null);

    try {
      const vehicleData: Record<string, any> = {
        // Required fields
        vin_sn: vehicleForm.vin.toUpperCase(),
        x_donor_vehicle_id: vehicleForm.donorId,
        x_arrival_date: vehicleForm.arrivalDate,
        x_status: "arrived",
        // Auto-filled from VIN decode
        x_year: vehicleForm.year ? parseInt(vehicleForm.year) : undefined,
        x_model: vehicleForm.model || undefined,
        x_trim: vehicleForm.trim || undefined,
        x_platform_code: vehicleForm.generation || undefined,
        // Optional fields (Quick form)
        x_exterior_color: vehicleForm.exteriorColor || undefined,
        x_mileage: vehicleForm.mileage ? parseInt(vehicleForm.mileage) : undefined,
        x_purchase_price: vehicleForm.purchasePrice ? parseFloat(vehicleForm.purchasePrice) : undefined,
      };

      // Parse yard location into row/slot if format is "A-12"
      if (vehicleForm.yardLocation) {
        const parts = vehicleForm.yardLocation.split("-");
        if (parts.length === 2) {
          vehicleData.x_yard_row = parts[0];
          vehicleData.x_yard_slot = parts[1];
        }
      }

      // Add Full Form fields if populated
      if (vehicleForm.stockNumber) vehicleData.x_stock_number = vehicleForm.stockNumber;
      if (vehicleForm.licensePlate) vehicleData.license_plate = vehicleForm.licensePlate;
      // Engine code from dropdown or auto-filled engine description mapped to code
      if (vehicleForm.engineCode) vehicleData.x_engine_code = vehicleForm.engineCode;
      if (vehicleForm.transmissionType) vehicleData.x_transmission_type = vehicleForm.transmissionType;
      // Body style - valid values: hatch, convertible, clubman, countryman, coupe, roadster, paceman
      const validBodyStyles = ["hatch", "convertible", "clubman", "countryman", "coupe", "roadster", "paceman"];
      if (vehicleForm.bodyStyle && validBodyStyles.includes(vehicleForm.bodyStyle)) {
        vehicleData.x_body_style = vehicleForm.bodyStyle;
      }
      if (vehicleForm.interiorColor) vehicleData.x_interior_color = vehicleForm.interiorColor;
      if (vehicleForm.vendor) vehicleData.x_vendor = vehicleForm.vendor;
      if (vehicleForm.vehicleSource) vehicleData.x_vehicle_source = vehicleForm.vehicleSource;
      if (vehicleForm.vehicleSourceDetails) vehicleData.x_vehicle_source_details = vehicleForm.vehicleSourceDetails;
      if (vehicleForm.titleStatus) vehicleData.x_title_status = vehicleForm.titleStatus;
      if (vehicleForm.yardRow) vehicleData.x_yard_row = vehicleForm.yardRow;
      if (vehicleForm.yardSlot) vehicleData.x_yard_slot = vehicleForm.yardSlot;
      if (vehicleForm.vehicleCondition) vehicleData.x_vehicle_condition = vehicleForm.vehicleCondition;
      if (vehicleForm.damageNotes) vehicleData.x_damage_notes = vehicleForm.damageNotes;
      if (vehicleForm.notes) vehicleData.x_notes = vehicleForm.notes;

      const response = await fetch("/api/vehicles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(vehicleData),
      });

      const result = await response.json();

      if (result.success) {
        setVehicleMessage({
          type: "success",
          text: `Vehicle created successfully! Donor ID: ${result.vehicle?.x_donor_vehicle_id || result.id}`
        });
        // Close modal after short delay
        setTimeout(() => {
          closeVehicleModal();
        }, 2000);
      } else {
        setVehicleMessage({ type: "error", text: result.error || "Failed to create vehicle" });
      }
    } catch (err) {
      setVehicleMessage({ type: "error", text: "Failed to submit vehicle" });
    } finally {
      setIsSubmittingVehicle(false);
    }
  }, [vehicleForm, closeVehicleModal]);

  const handleBatchSync = async () => {
    setIsSyncing(true);
    setSyncMessage(null);
    try {
      const response = await fetch("/api/internal/projections/used-parts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "refresh_batch" }),
      });
      const result = await response.json();
      if (result.success) {
        setSyncMessage({ type: "success", text: `Synced ${result.data?.total || 0} items successfully` });
      } else {
        setSyncMessage({ type: "error", text: result.error || "Sync failed" });
      }
    } catch (err) {
      setSyncMessage({ type: "error", text: "Sync request failed" });
    } finally {
      setIsSyncing(false);
    }
  };

  // Render dropdown menu items
  const renderDropdownItem = (item: any, index: number) => {
    if (item.divider) {
      return <div key={index} className="dropdown-divider" />;
    }
    if (item.header) {
      return <div key={index} className="dropdown-header">{item.header}</div>;
    }
    return (
      <div
        key={index}
        className="dropdown-item"
        onClick={() => handleMenuAction(item.action)}
      >
        <span className="icon">{item.icon}</span>
        <span className="label">{item.label}</span>
        {item.badge && <span className="badge">{item.badge}</span>}
      </div>
    );
  };

  // Vehicle Intake Modal - supports Quick and Full modes
  const vehicleModalMarkup = (
    <Modal
      open={vehicleModalOpen}
      onClose={closeVehicleModal}
      title={isFullForm ? "Full Vehicle Intake" : "Quick Vehicle Intake"}
      primaryAction={{
        content: isSubmittingVehicle ? "Creating..." : "Add Vehicle",
        onAction: handleSubmitVehicle,
        loading: isSubmittingVehicle,
        disabled: !vehicleForm.vin || !vehicleForm.donorId || !vehicleForm.yardLocation || isLoadingDonorId,
      }}
      secondaryActions={[
        {
          content: "Cancel",
          onAction: closeVehicleModal,
        },
      ]}
      large={isFullForm}
    >
      <Modal.Section>
        <BlockStack gap="400">
          {vehicleMessage && (
            <Banner
              tone={vehicleMessage.type === "success" ? "success" : "critical"}
              onDismiss={() => setVehicleMessage(null)}
            >
              <p>{vehicleMessage.text}</p>
            </Banner>
          )}

          {/* Form Mode Toggle */}
          <InlineStack align="end">
            <Button
              onClick={() => setIsFullForm(!isFullForm)}
              variant="plain"
              icon={isFullForm ? undefined : undefined}
            >
              {isFullForm ? "← Switch to Quick Intake" : "Switch to Full Intake →"}
            </Button>
          </InlineStack>

          {/* Hidden file input for camera capture */}
          <input
            type="file"
            ref={fileInputRef}
            accept="image/*"
            capture="environment"
            style={{ display: "none" }}
            onChange={handleVinImageCapture}
          />

          {/* ===== REQUIRED FIELDS ===== */}
          <Card>
            <BlockStack gap="300">
              <Text as="h3" variant="headingSm">Required</Text>

              {/* VIN with Scan and Decode Buttons */}
              <BlockStack gap="200">
                <TextField
                  label="VIN"
                  value={vehicleForm.vin}
                  onChange={handleFormChange("vin")}
                  autoComplete="off"
                  placeholder="Scan or enter VIN"
                  maxLength={17}
                  requiredIndicator
                />
                <InlineStack gap="200">
                  <Button
                    onClick={handleScanVinClick}
                    loading={isScanningVin}
                    icon={CameraIcon}
                    variant="secondary"
                  >
                    Scan VIN
                  </Button>
                  <Button
                    onClick={handleDecodeVin}
                    loading={isDecodingVin}
                    disabled={vehicleForm.vin.length < 11}
                    icon={SearchIcon}
                    variant="primary"
                  >
                    Decode
                  </Button>
                </InlineStack>
              </BlockStack>

              <FormLayout.Group>
                <TextField
                  label="Donor ID"
                  value={isLoadingDonorId ? "Loading..." : vehicleForm.donorId}
                  onChange={() => {}} // Read-only - assigned by Odoo
                  autoComplete="off"
                  readOnly
                  helpText="Auto-assigned by Odoo"
                  loading={isLoadingDonorId}
                />
                <TextField
                  label="Yard Location"
                  value={vehicleForm.yardLocation}
                  onChange={handleFormChange("yardLocation")}
                  autoComplete="off"
                  placeholder="A-12"
                  requiredIndicator
                  helpText="Row-Slot (e.g., A-12)"
                />
              </FormLayout.Group>

              <TextField
                label="Arrival Date"
                type="date"
                value={vehicleForm.arrivalDate}
                onChange={handleFormChange("arrivalDate")}
                requiredIndicator
              />
            </BlockStack>
          </Card>

          {/* ===== AUTO-FILLED FROM VIN ===== */}
          {vinDecodeResult && (
            <Card background="bg-surface-secondary">
              <BlockStack gap="300">
                <InlineStack align="space-between">
                  <Text as="h3" variant="headingSm">Auto-filled from VIN</Text>
                  <Badge tone="success">Decoded</Badge>
                </InlineStack>
                <InlineGrid columns={2} gap="200">
                  <Text as="span"><strong>Year:</strong> {vehicleForm.year || "—"}</Text>
                  <Text as="span"><strong>Model:</strong> {vehicleForm.model || "—"}</Text>
                  <Text as="span"><strong>Trim:</strong> {vehicleForm.trim || "—"}</Text>
                  <Text as="span"><strong>Engine:</strong> {vehicleForm.engine || "—"}</Text>
                  <Text as="span"><strong>Generation:</strong> {vehicleForm.generation || "—"}</Text>
                  <Text as="span"><strong>Color:</strong> {vinDecodeResult.exteriorColor || "—"}</Text>
                </InlineGrid>
              </BlockStack>
            </Card>
          )}

          {/* ===== OPTIONAL FIELDS ===== */}
          <Card>
            <BlockStack gap="300">
              <Text as="h3" variant="headingSm" tone="subdued">Optional</Text>

              {/* Engine Code - auto-detected from VIN or select manually */}
              <Select
                label="Engine Code"
                options={engineCodeOptions}
                value={vehicleForm.engineCode}
                onChange={handleFormChange("engineCode")}
                helpText={vehicleForm.engine ? `VIN: ${vehicleForm.engine}` : "Select engine code"}
              />

              <FormLayout.Group>
                <Select
                  label="Exterior Color"
                  options={[
                    { label: "Select Color (optional)", value: "" },
                    ...exteriorColors.map((c) => ({
                      label: `${c.name} [${c.code}]`,
                      value: c.code,
                    })),
                  ]}
                  value={vehicleForm.exteriorColorCode}
                  onChange={(value) => {
                    const color = exteriorColors.find((c) => c.code === value);
                    setVehicleForm((prev) => ({
                      ...prev,
                      exteriorColorCode: value,
                      exteriorColor: color?.name || "",
                    }));
                  }}
                />
                <TextField
                  label="Mileage"
                  type="number"
                  value={vehicleForm.mileage}
                  onChange={handleFormChange("mileage")}
                  autoComplete="off"
                  placeholder="75000"
                  suffix="mi"
                />
              </FormLayout.Group>

              <TextField
                label="Purchase Price"
                type="number"
                value={vehicleForm.purchasePrice}
                onChange={handleFormChange("purchasePrice")}
                autoComplete="off"
                prefix="$"
                placeholder="5000"
              />

              <TextField
                label="Damage Notes"
                value={vehicleForm.damageNotes}
                onChange={handleFormChange("damageNotes")}
                autoComplete="off"
                multiline={2}
                placeholder="Front-end collision, flood damage, etc."
              />
            </BlockStack>
          </Card>

          {/* ===== FULL FORM ADDITIONAL FIELDS ===== */}
          {isFullForm && (
            <>
              {/* Identification Section */}
              <Card>
                <BlockStack gap="300">
                  <Text as="h3" variant="headingSm">Identification</Text>
                  <FormLayout.Group>
                    <TextField
                      label="Stock Number"
                      value={vehicleForm.stockNumber}
                      onChange={handleFormChange("stockNumber")}
                      autoComplete="off"
                      placeholder="Optional internal stock #"
                    />
                    <TextField
                      label="License Plate"
                      value={vehicleForm.licensePlate}
                      onChange={handleFormChange("licensePlate")}
                      autoComplete="off"
                      placeholder="ABC-1234"
                    />
                  </FormLayout.Group>
                </BlockStack>
              </Card>

              {/* Vehicle Specs Section */}
              <Card>
                <BlockStack gap="300">
                  <Text as="h3" variant="headingSm">Vehicle Specifications</Text>
                  <FormLayout.Group>
                    <Select
                      label="Engine Code"
                      options={engineCodeOptions}
                      value={vehicleForm.engineCode}
                      onChange={handleFormChange("engineCode")}
                    />
                    <Select
                      label="Transmission"
                      options={transmissionOptions}
                      value={vehicleForm.transmissionType}
                      onChange={handleFormChange("transmissionType")}
                    />
                  </FormLayout.Group>
                  <FormLayout.Group>
                    <Select
                      label="Body Style"
                      options={bodyStyleOptions}
                      value={vehicleForm.bodyStyle}
                      onChange={handleFormChange("bodyStyle")}
                    />
                    <Select
                      label="Interior Color"
                      options={[
                        { label: "Select Interior Color", value: "" },
                        ...interiorColors.map((c) => ({
                          label: `${c.name} [${c.code}]`,
                          value: c.code,
                        })),
                      ]}
                      value={vehicleForm.interiorColorCode}
                      onChange={(value) => {
                        const color = interiorColors.find((c) => c.code === value);
                        setVehicleForm((prev) => ({
                          ...prev,
                          interiorColorCode: value,
                          interiorColor: color?.name || "",
                        }));
                      }}
                    />
                  </FormLayout.Group>
                </BlockStack>
              </Card>

              {/* Acquisition Section */}
              <Card>
                <BlockStack gap="300">
                  <Text as="h3" variant="headingSm">Acquisition Details</Text>
                  <FormLayout.Group>
                    <TextField
                      label="Vendor / Seller"
                      value={vehicleForm.vendor}
                      onChange={handleFormChange("vendor")}
                      autoComplete="off"
                      placeholder="Copart, IAA, Private seller, etc."
                    />
                    <Select
                      label="Vehicle Source"
                      options={vehicleSourceOptions}
                      value={vehicleForm.vehicleSource}
                      onChange={handleFormChange("vehicleSource")}
                    />
                  </FormLayout.Group>
                  <FormLayout.Group>
                    <TextField
                      label="Source Details"
                      value={vehicleForm.vehicleSourceDetails}
                      onChange={handleFormChange("vehicleSourceDetails")}
                      autoComplete="off"
                      placeholder="Lot #, auction date, etc."
                    />
                    <Select
                      label="Title Status"
                      options={titleStatusOptions}
                      value={vehicleForm.titleStatus}
                      onChange={handleFormChange("titleStatus")}
                    />
                  </FormLayout.Group>
                </BlockStack>
              </Card>

              {/* Location Section */}
              <Card>
                <BlockStack gap="300">
                  <Text as="h3" variant="headingSm">Yard Location (Detailed)</Text>
                  <FormLayout.Group>
                    <TextField
                      label="Yard Row"
                      value={vehicleForm.yardRow}
                      onChange={handleFormChange("yardRow")}
                      autoComplete="off"
                      placeholder="A"
                    />
                    <TextField
                      label="Yard Slot"
                      value={vehicleForm.yardSlot}
                      onChange={handleFormChange("yardSlot")}
                      autoComplete="off"
                      placeholder="12"
                    />
                  </FormLayout.Group>
                </BlockStack>
              </Card>

              {/* Condition & Notes Section */}
              <Card>
                <BlockStack gap="300">
                  <Text as="h3" variant="headingSm">Condition & Notes</Text>
                  <TextField
                    label="Overall Vehicle Condition"
                    value={vehicleForm.vehicleCondition}
                    onChange={handleFormChange("vehicleCondition")}
                    autoComplete="off"
                    multiline={2}
                    placeholder="General condition assessment..."
                  />
                  <TextField
                    label="Additional Notes"
                    value={vehicleForm.notes}
                    onChange={handleFormChange("notes")}
                    autoComplete="off"
                    multiline={3}
                    placeholder="Any other relevant information..."
                  />
                </BlockStack>
              </Card>
            </>
          )}
        </BlockStack>
      </Modal.Section>
    </Modal>
  );

  // All Vehicles List Modal
  const vehiclesListModalMarkup = (
    <Modal
      open={vehiclesListOpen}
      onClose={closeVehiclesListModal}
      title={vehiclesStatusFilter
        ? `Vehicles - ${VEHICLE_STATUSES.find(s => s.value === vehiclesStatusFilter)?.label || vehiclesStatusFilter}`
        : "All Vehicles"
      }
      large
      secondaryActions={[
        {
          content: "Close",
          onAction: closeVehiclesListModal,
        },
      ]}
    >
      <Modal.Section>
        <BlockStack gap="400">
          {/* Status Filter Buttons */}
          <InlineStack gap="200" wrap>
            <Button
              size="slim"
              pressed={vehiclesStatusFilter === null}
              onClick={() => handleStatusFilter(null)}
            >
              All
            </Button>
            {VEHICLE_STATUSES.map((status) => (
              <Button
                key={status.value}
                size="slim"
                pressed={vehiclesStatusFilter === status.value}
                onClick={() => handleStatusFilter(status.value)}
              >
                {status.label}
              </Button>
            ))}
          </InlineStack>

          <Divider />

          {/* Vehicles Table */}
          {isLoadingVehicles ? (
            <BlockStack gap="400" inlineAlign="center">
              <Spinner size="large" />
              <Text as="p" variant="bodyMd" tone="subdued">Loading vehicles...</Text>
            </BlockStack>
          ) : vehiclesError ? (
            <Banner tone="critical">
              <p>{vehiclesError}</p>
            </Banner>
          ) : vehiclesList.length === 0 ? (
            <Banner tone="info">
              <p>No vehicles found{vehiclesStatusFilter ? ` with status "${VEHICLE_STATUSES.find(s => s.value === vehiclesStatusFilter)?.label}"` : ""}.</p>
            </Banner>
          ) : (
            <BlockStack gap="200">
              <Text as="p" variant="bodySm" tone="subdued">
                Showing {vehiclesList.length} vehicle{vehiclesList.length !== 1 ? "s" : ""}
              </Text>
              <DataTable
                columnContentTypes={["text", "text", "text", "text", "text", "text"]}
                headings={["Donor ID", "Year", "Model", "VIN", "Status", "Location"]}
                rows={vehiclesList.map((vehicle) => [
                  vehicle.x_donor_id || vehicle.license_plate || "-",
                  vehicle.model_year || "-",
                  vehicle.model_id?.[1] || "-",
                  vehicle.vin_sn || "-",
                  vehicle.x_status || "-",
                  vehicle.x_yard_location || "-",
                ])}
              />
            </BlockStack>
          )}
        </BlockStack>
      </Modal.Section>
    </Modal>
  );

  return (
    <AppProvider i18n={{}}>
      <style dangerouslySetInnerHTML={{ __html: navStyles }} />

      {/* Vehicle Intake Modal */}
      {vehicleModalMarkup}

      {/* All Vehicles List Modal */}
      {vehiclesListModalMarkup}

      {/* Horizontal Navigation Bar */}
      <nav className="top-nav">
        <div className="nav-container">
          <div className="nav-brand">
            <div className="brand-icon">🔧</div>
            <h1>Auto Dismantler</h1>
          </div>

          <ul className="nav-menu">
            {Object.entries(menuStructure).map(([key, menu]) => (
              <li key={key} className="nav-item">
                <div className="nav-link">
                  <span>{menu.icon}</span>
                  <span>{menu.label}</span>
                  <span className="arrow">▼</span>
                </div>
                <div className="dropdown">
                  {menu.items.map((item, index) => renderDropdownItem(item, index))}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </nav>

      {/* Main Content */}
      <div className="main-content">
        <div className="content-container">
          {error && (
            <Box paddingBlockEnd="400">
              <Banner tone="warning">
                <p>{error}</p>
              </Banner>
            </Box>
          )}

          {/* Dashboard Section */}
          <section id="dashboard" style={{ marginBottom: "48px" }}>
            <Page title="Dashboard">
              <BlockStack gap="500">
                <Text as="p" variant="bodyMd" tone="subdued">
                  Auto Dismantler - Vehicle Dismantling & Parts Inventory Management
                </Text>

                <InlineGrid gap="400" columns={{ xs: 1, sm: 2, lg: 4 }}>
                  <Card>
                    <BlockStack gap="200">
                      <InlineStack align="space-between">
                        <Text as="h2" variant="headingMd">Total Parts</Text>
                        <Box as="span" color="text-success">
                          <ProductIcon />
                        </Box>
                      </InlineStack>
                      <Text as="p" variant="heading2xl">
                        {stats.totalProjections}
                      </Text>
                      <Text as="p" variant="bodySm" tone="subdued">
                        Parts in system
                      </Text>
                    </BlockStack>
                  </Card>

                  <Card>
                    <BlockStack gap="200">
                      <InlineStack align="space-between">
                        <Text as="h2" variant="headingMd">Pending Review</Text>
                        <Box as="span" color="text-warning">
                          <ClockIcon />
                        </Box>
                      </InlineStack>
                      <Text as="p" variant="heading2xl">
                        {stats.pendingReview}
                      </Text>
                      <Text as="p" variant="bodySm" tone="subdued">
                        Awaiting approval
                      </Text>
                    </BlockStack>
                  </Card>

                  <Card>
                    <BlockStack gap="200">
                      <InlineStack align="space-between">
                        <Text as="h2" variant="headingMd">Ready to Publish</Text>
                        <Box as="span" color="text-info">
                          <CheckCircleIcon />
                        </Box>
                      </InlineStack>
                      <Text as="p" variant="heading2xl">
                        {stats.readyToPublish}
                      </Text>
                      <Text as="p" variant="bodySm" tone="subdued">
                        Approved for Shopify
                      </Text>
                    </BlockStack>
                  </Card>

                  <Card>
                    <BlockStack gap="200">
                      <InlineStack align="space-between">
                        <Text as="h2" variant="headingMd">Published</Text>
                        <Box as="span" color="text-success">
                          <CheckCircleIcon />
                        </Box>
                      </InlineStack>
                      <Text as="p" variant="heading2xl">
                        {stats.published}
                      </Text>
                      <Text as="p" variant="bodySm" tone="subdued">
                        Live on Shopify
                      </Text>
                    </BlockStack>
                  </Card>
                </InlineGrid>

                {/* Recent Activity */}
                <Card>
                  <BlockStack gap="300">
                    <Text as="h2" variant="headingMd">Recent Sync Activity</Text>
                    {recentSyncRuns.length > 0 ? (
                      <BlockStack gap="200">
                        {recentSyncRuns.map((run: any) => (
                          <InlineStack key={run.id} align="space-between">
                            <InlineStack gap="200">
                              <Badge tone={run.status === "success" ? "success" : run.status === "error" ? "critical" : "info"}>
                                {run.status}
                              </Badge>
                              <Text as="span">{run.runType}</Text>
                            </InlineStack>
                            <Text as="span" tone="subdued">
                              {new Date(run.startedAt).toLocaleString()}
                            </Text>
                          </InlineStack>
                        ))}
                      </BlockStack>
                    ) : (
                      <Text as="p" tone="subdued">No recent sync activity</Text>
                    )}
                  </BlockStack>
                </Card>
              </BlockStack>
            </Page>
          </section>

          <Divider />

          {/* Inventory Section */}
          <section id="inventory" style={{ marginTop: "48px", marginBottom: "48px", scrollMarginTop: "80px" }}>
            <Page title="Inventory Management">
              <Layout>
                <Layout.Section>
                  <Card>
                    <BlockStack gap="400">
                      <Text as="h2" variant="headingMd">
                        Used Parts Projections
                      </Text>
                      <Text as="p">
                        View and manage used parts synced from Odoo. Each part goes through
                        AI listing generation, human review, and Shopify publishing.
                      </Text>
                      <InlineStack gap="200">
                        <Button variant="primary" url="/app/inventory">
                          View All Projections
                        </Button>
                        <Button onClick={handleBatchSync} loading={isSyncing}>
                          Sync from Odoo
                        </Button>
                      </InlineStack>
                    </BlockStack>
                  </Card>
                </Layout.Section>
                <Layout.Section variant="oneThird">
                  <Card>
                    <BlockStack gap="300">
                      <Text as="h2" variant="headingMd">
                        Workflow Status
                      </Text>
                      <Box padding="200" background="bg-surface-secondary" borderRadius="200">
                        <BlockStack gap="200">
                          <InlineStack align="space-between">
                            <Text as="span">Pending Sync</Text>
                            <Badge>{stats.pendingSync}</Badge>
                          </InlineStack>
                          <InlineStack align="space-between">
                            <Text as="span">AI Generated</Text>
                            <Badge tone="info">{stats.aiGenerated}</Badge>
                          </InlineStack>
                          <InlineStack align="space-between">
                            <Text as="span">In Review</Text>
                            <Badge tone="warning">{stats.pendingReview}</Badge>
                          </InlineStack>
                          <InlineStack align="space-between">
                            <Text as="span">Ready</Text>
                            <Badge tone="success">{stats.readyToPublish}</Badge>
                          </InlineStack>
                          <InlineStack align="space-between">
                            <Text as="span">Published</Text>
                            <Badge tone="success">{stats.published}</Badge>
                          </InlineStack>
                        </BlockStack>
                      </Box>
                    </BlockStack>
                  </Card>
                </Layout.Section>
              </Layout>
            </Page>
          </section>

          <Divider />

          {/* Sync Section */}
          <section id="sync" style={{ marginTop: "48px", marginBottom: "48px", scrollMarginTop: "80px" }}>
            <Page title="Odoo Sync">
              <Layout>
                <Layout.Section>
                  <BlockStack gap="400">
                    {syncMessage && (
                      <Banner tone={syncMessage.type === "success" ? "success" : "critical"} onDismiss={() => setSyncMessage(null)}>
                        <p>{syncMessage.text}</p>
                      </Banner>
                    )}

                    <Card>
                      <BlockStack gap="400">
                        <Text as="h2" variant="headingMd">
                          Sync Operations
                        </Text>
                        <Text as="p">
                          Synchronize inventory data between Odoo ERP and Shopify. Supports
                          batch syncing, incremental updates, and conflict resolution.
                        </Text>

                        {isSyncing && (
                          <BlockStack gap="200">
                            <InlineStack gap="200" blockAlign="center">
                              <Spinner size="small" />
                              <Text as="span">Syncing inventory data...</Text>
                            </InlineStack>
                            <ProgressBar progress={75} tone="primary" />
                          </BlockStack>
                        )}

                        <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
                          <Card background="bg-surface-secondary">
                            <BlockStack gap="200">
                              <Text as="h3" variant="headingSm">Batch Sync</Text>
                              <Text as="p" variant="bodySm">
                                Sync all ready-to-publish parts from Odoo
                              </Text>
                              <Button onClick={handleBatchSync} loading={isSyncing}>
                                Start Batch Sync
                              </Button>
                            </BlockStack>
                          </Card>
                          <Card background="bg-surface-secondary">
                            <BlockStack gap="200">
                              <Text as="h3" variant="headingSm">Prepare for Publish</Text>
                              <Text as="p" variant="bodySm">
                                Validate and prepare items for Shopify
                              </Text>
                              <Button>Prepare Batch</Button>
                            </BlockStack>
                          </Card>
                        </InlineGrid>
                      </BlockStack>
                    </Card>
                  </BlockStack>
                </Layout.Section>
                <Layout.Section variant="oneThird">
                  <Card>
                    <BlockStack gap="300">
                      <Text as="h2" variant="headingMd">
                        Last Sync
                      </Text>
                      {recentSyncRuns.length > 0 ? (
                        <BlockStack gap="100">
                          <Text as="p">
                            <strong>Status:</strong>{" "}
                            <Badge tone={recentSyncRuns[0].status === "success" ? "success" : "critical"}>
                              {recentSyncRuns[0].status}
                            </Badge>
                          </Text>
                          <Text as="p" tone="subdued">
                            {new Date(recentSyncRuns[0].startedAt).toLocaleString()}
                          </Text>
                        </BlockStack>
                      ) : (
                        <Text as="p" tone="subdued">
                          No sync runs yet
                        </Text>
                      )}
                    </BlockStack>
                  </Card>
                </Layout.Section>
              </Layout>
            </Page>
          </section>

          <Divider />

          {/* Settings Section */}
          <section id="settings" style={{ marginTop: "48px", marginBottom: "48px", scrollMarginTop: "80px" }}>
            <Page title="Settings">
              <Layout>
                <Layout.Section>
                  <Card>
                    <BlockStack gap="400">
                      <Text as="h2" variant="headingMd">
                        Configuration
                      </Text>
                      <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
                        <Card background="bg-surface-secondary">
                          <BlockStack gap="200">
                            <Text as="h3" variant="headingSm">Odoo Connection</Text>
                            <Text as="p" variant="bodySm">
                              Configure Odoo API credentials and endpoints
                            </Text>
                            <Button url="/app/settings">Configure Odoo</Button>
                          </BlockStack>
                        </Card>
                        <Card background="bg-surface-secondary">
                          <BlockStack gap="200">
                            <Text as="h3" variant="headingSm">AI Generation</Text>
                            <Text as="p" variant="bodySm">
                              Configure AI listing generation settings
                            </Text>
                            <Button>Configure AI</Button>
                          </BlockStack>
                        </Card>
                        <Card background="bg-surface-secondary">
                          <BlockStack gap="200">
                            <Text as="h3" variant="headingSm">VIN Decoder</Text>
                            <Text as="p" variant="bodySm">
                              Configure VIN decoding API credentials
                            </Text>
                            <Button>Configure VIN</Button>
                          </BlockStack>
                        </Card>
                        <Card background="bg-surface-secondary">
                          <BlockStack gap="200">
                            <Text as="h3" variant="headingSm">Shopify Publishing</Text>
                            <Text as="p" variant="bodySm">
                              Configure Shopify publish settings
                            </Text>
                            <Button>Configure Publishing</Button>
                          </BlockStack>
                        </Card>
                      </InlineGrid>
                    </BlockStack>
                  </Card>
                </Layout.Section>

                <Layout.Section variant="oneThird">
                  <Card>
                    <BlockStack gap="300">
                      <Text as="h2" variant="headingMd">
                        Quick Links
                      </Text>
                      <BlockStack gap="200">
                        <Button url="/app" fullWidth>
                          Open in Shopify Admin
                        </Button>
                        <Button url="https://shopify.dev" external fullWidth variant="plain">
                          Shopify Dev Docs
                        </Button>
                      </BlockStack>
                    </BlockStack>
                  </Card>
                </Layout.Section>
              </Layout>
            </Page>
          </section>

          {/* Footer */}
          <Box paddingBlock="600">
            <InlineStack align="center">
              <Text as="p" variant="bodySm" tone="subdued">
                Auto Dismantler • Powered by Shopify
              </Text>
            </InlineStack>
          </Box>
        </div>
      </div>
    </AppProvider>
  );
}
