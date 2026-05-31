export const vendorDashboardStats = [
  { label: 'Workers', value: '18', trend: { value: 9, direction: 'up' as const } },
  { label: 'Draft Invoices', value: '4', trend: { value: 2, direction: 'up' as const } },
  { label: 'Awaiting Payment', value: '$48.2K', trend: { value: 6, direction: 'up' as const } },
  { label: 'Tickets Open', value: '3', trend: { value: 1, direction: 'down' as const } },
];

export const vendorOpenWeeks = [
  {
    id: 'PO-1842-W1',
    consultant: 'Amelia Brooks',
    customer: 'Axiom Digital Ops',
    weekEnding: '2026-02-28',
    poLine: 'PO-1842 / Line 02',
    hours: 40,
    rate: 88,
    amount: 3520,
    readiness: 'Ready to invoice',
  },
  {
    id: 'PO-1842-W2',
    consultant: 'Amelia Brooks',
    customer: 'Axiom Digital Ops',
    weekEnding: '2026-03-06',
    poLine: 'PO-1842 / Line 02',
    hours: 38,
    rate: 88,
    amount: 3344,
    readiness: 'Ready to invoice',
  },
  {
    id: 'PO-1931-W1',
    consultant: 'Victor Nguyen',
    customer: 'Axiom Enterprise Support',
    weekEnding: '2026-03-06',
    poLine: 'PO-1931 / Line 04',
    hours: 42,
    rate: 95,
    amount: 3990,
    readiness: 'Pending backup',
  },
  {
    id: 'PO-1931-W2',
    consultant: 'Victor Nguyen',
    customer: 'Axiom Enterprise Support',
    weekEnding: '2026-03-13',
    poLine: 'PO-1931 / Line 04',
    hours: 40,
    rate: 95,
    amount: 3800,
    readiness: 'Ready to invoice',
  },
];

export const vendorTickets = [
  {
    id: 'TCK-4412',
    subject: 'PO line missing for week ending March 6',
    category: 'Missing PO',
    status: 'open',
    owner: 'Finance queue',
    updatedAt: '2h ago',
  },
  {
    id: 'TCK-4381',
    subject: 'Invoice INV-2602-009 shows mismatch',
    category: 'Mismatch',
    status: 'in-progress',
    owner: 'AP operations',
    updatedAt: 'Yesterday',
  },
  {
    id: 'TCK-4304',
    subject: 'Payment status follow-up for INV-2512-021',
    category: 'Payment query',
    status: 'resolved',
    owner: 'Finance queue',
    updatedAt: '3 days ago',
  },
];

export const vendorNotifications = [
  {
    title: 'Invoice INV-2603-014 submitted successfully',
    detail: 'Your monthly invoice is now in the finance validation queue.',
    timestamp: 'Today, 9:15 AM',
  },
  {
    title: 'Ticket TCK-4381 received an internal reply',
    detail: 'Axiom AP requested a corrected supporting timesheet for one consultant line.',
    timestamp: 'Today, 7:40 AM',
  },
  {
    title: 'PO sync completed with one new open line',
    detail: 'Week ending March 13 is now available to bill under PO-1931.',
    timestamp: 'Yesterday, 8:05 PM',
  },
  {
    title: 'Payment released for INV-2512-021',
    detail: 'Release was posted after invoice approval completed successfully.',
    timestamp: 'March 10, 2026',
  },
];

export const axiomTicketInbox = [
  {
    id: 'TCK-4412',
    vendor: 'Northstar Staffing Partners',
    subject: 'PO line missing for week ending March 6',
    priority: 'High',
    sla: '3h remaining',
    status: 'Open',
  },
  {
    id: 'TCK-4381',
    vendor: 'Northstar Staffing Partners',
    subject: 'Invoice mismatch clarification requested',
    priority: 'Medium',
    sla: '9h remaining',
    status: 'Waiting on vendor',
  },
  {
    id: 'TCK-4375',
    vendor: 'TalentSpring',
    subject: 'Payment query for February release',
    priority: 'Medium',
    sla: '6h remaining',
    status: 'Needs response',
  },
];
