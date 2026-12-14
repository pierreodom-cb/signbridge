import SinceLastTime from "@/components/SinceLastTime";
import Today from "@/components/Today";
import Translator from "@/components/Translator";

export default function Home() {
  return (
    <div className="flex flex-col gap-14">
      <SinceLastTime />
      <Today />
      <Translator />
    </div>
  );
}
