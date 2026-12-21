import { redirect } from "next/navigation";

/**
 * The old Requests tab. Clients now book a vendor directly, so there is no
 * request inbox: new bookings arrive confirmed on the dashboard and calendar.
 */
export default async function VendorRequestsPage({ params }: PageProps<"/provider/[id]/requests">) {
  const { id } = await params;
  redirect(`/provider/${id}`);
}
