import { ShieldAlert } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Card from '../components/ui/Card'
import { EmptyState } from '../components/ui/States'

export default function ActivityLogs() {
  return (
    <>
      <PageHeader
        crumb="Governance / Activity Logs"
        title="Organization 1 activity logs"
        description="Operational activity should come from the Organization 1 data source."
      />
      <Card className="p-5">
        <EmptyState
          icon={ShieldAlert}
          title="Organization 1 activity logs are not connected yet"
          message="The current read-only Organization 1 API does not expose an activity-log resource, so there are no operational events to display here yet. This page intentionally does not show unrelated Super Admin audit records."
        />
      </Card>
    </>
  )
}
