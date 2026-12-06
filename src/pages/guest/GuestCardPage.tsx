import { GuestCard } from "@/components/guest/GuestCard";
import { useGuest } from "@/pages/guest/GuestLayout";

export default function GuestCardPage() {
  const { data } = useGuest();
  return <GuestCard data={data} />;
}
