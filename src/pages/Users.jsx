import { useState } from "react";
import { Users as UsersIcon } from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import Badge from "../components/ui/Badge";
import DataTable from "../components/ui/DataTable";
import FilterBar from "../components/ui/FilterBar";
import Pagination from "../components/ui/Pagination";
import Avatar from "../components/ui/Avatar";
import { ActiveBadge } from "../components/ui/Badges";
import { EmptyState } from "../components/ui/States";
import useQuery from "../hooks/useQuery";
import useDebounce from "../hooks/useDebounce";
import { cleanSearch } from "../lib/db";
import { companyOrgApi } from "../lib/companyOrgApi";
import { formatShortDateTime } from "../lib/format";

const PAGE = 10;

export default function Users() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [org, setOrg] = useState("all");
  const orgs = useQuery(() => companyOrgApi("organizations"), []);
  const [page, setPage] = useState(1);
  const q = useDebounce(cleanSearch(search));
  const list = useQuery(
    () =>
      companyOrgApi("staff", {
        adminOnly: true,
        organizationId: org,
        page,
        limit: PAGE,
        search: q,
        status,
      }),
    [page, q, status, org],
  );
  const change = (setter) => (value) => {
    setter(value);
    setPage(1);
  };
  const hasFilters = Boolean(search || status !== "all" || org !== "all");

  const columns = [
    {
      key: "organization_name",
      header: "Organization",
      render: (person) => person.organization_name || "—",
    },
    {
      key: "name",
      header: "Name / email",
      render: (person) => (
        <div className="flex items-center gap-2.5">
          <Avatar name={person.full_name || person.email} />
          <div className="leading-tight">
            <p className="text-[12px] text-ink">{person.full_name}</p>
            <p className="text-[10px] text-ink-muted">
              {person.email || "No email recorded"}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "phone",
      header: "Contact",
      render: (person) => person.phone || "—",
    },
    {
      key: "role",
      header: "Role",
      render: (person) => <Badge tone="info">{person.role || "Admin"}</Badge>,
    },
    {
      key: "is_active",
      header: "Status",
      render: (person) => <ActiveBadge active={person.is_active} />,
    },
    {
      key: "last_login_at",
      header: "Last login",
      render: (person) => formatShortDateTime(person.last_login_at),
    },
  ];

  return (
    <>
      <PageHeader
        crumb="People / Users"
        title="Users"
        description="The administrator account of each connected organization. This view is read-only; Super Admin identity and permissions remain managed centrally."
      />

      <FilterBar
        search={search}
        onSearch={change(setSearch)}
        searchPlaceholder="Search admin name or email…"
        hasFilters={hasFilters}
        onClear={() => {
          setSearch("");
          setStatus("all");
          setOrg("all");
          setPage(1);
        }}
        selects={[
          {
            label: "Organization",
            value: org,
            onChange: change(setOrg),
            options: [
              ["all", "All organizations"],
              ...(orgs.data?.data ?? []).map((o) => [o.id, o.name]),
            ],
          },
          {
            label: "Status",
            value: status,
            onChange: change(setStatus),
            options: [
              ["all", "All statuses"],
              ["active", "Active"],
              ["inactive", "Inactive"],
            ],
          },
        ]}
      />

      <DataTable
        columns={columns}
        rows={list.data?.data}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        empty={
          <EmptyState
            icon={UsersIcon}
            title={
              hasFilters
                ? "No admins match your filters"
                : "No admin accounts found"
            }
            message="Organization administrator accounts will appear here automatically."
          />
        }
        footer={
          <Pagination
            page={page}
            pageSize={PAGE}
            total={list.data?.count ?? 0}
            onPage={setPage}
          />
        }
      />
    </>
  );
}
