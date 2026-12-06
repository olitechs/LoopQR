import { GuestHome } from "@/components/guest/GuestHome";
import { useGuest } from "@/pages/guest/GuestLayout";

export default function GuestHomePage() {
  const { data, navigateTab } = useGuest();
  return <GuestHome data={data} onNavigate={navigateTab} />;
}
