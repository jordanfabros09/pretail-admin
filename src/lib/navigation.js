import {
  LayoutDashboard,
  Building2,
  Package,
  Users,
  ContactRound,
  CreditCard,
  Boxes,
  ChartNoAxesCombined,
  History,
  Settings,
  Truck,
  ClipboardList,
} from "lucide-react";

// Order, labels and icons come straight from the Figma sidebar.
export const NAV_ITEMS = [
  {
    to: "/dashboard",
    label: "Dashboard",
    icon: LayoutDashboard,
    title: "Super Admin Dashboard",
  },
  {
    to: "/organizations",
    label: "Organizations",
    icon: Building2,
    title: "Organizations",
  },
  {
    to: "/products",
    label: "Products",
    icon: Package,
    title: "Product Management",
  },
  { to: "/users", label: "Users", icon: Users, title: "Users" },
  {
    to: "/customers",
    label: "Customers",
    icon: ContactRound,
    title: "Customers",
  },
  {
    to: "/transactions",
    label: "Transactions",
    icon: CreditCard,
    title: "Transaction Monitoring",
  },
  { to: "/inventory", label: "Inventory", icon: Boxes, title: "Inventory" },
  { to: "/suppliers", label: "Suppliers", icon: Truck, title: "Suppliers" },
  {
    to: "/purchases",
    label: "Purchases",
    icon: ClipboardList,
    title: "Purchase Orders",
  },
  {
    to: "/reports",
    label: "Reports",
    icon: ChartNoAxesCombined,
    title: "Reports",
  },
  {
    to: "/logs",
    label: "Activity Logs",
    icon: History,
    title: "Activity / Audit Logs",
  },
  {
    to: "/settings",
    label: "System Settings",
    icon: Settings,
    title: "System Settings",
  },
];
