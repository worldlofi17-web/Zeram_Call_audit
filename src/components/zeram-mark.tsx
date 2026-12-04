import Image from "next/image";

export function ZeramMark() {
  return (
    <span className="relative block h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-[#040709] ring-1 ring-emerald-300/20">
      <Image
        src="/zeram-logo.png"
        alt=""
        width={76}
        height={76}
        className="absolute -left-[19px] -top-[12px] h-[76px] w-[76px] max-w-none"
      />
    </span>
  );
}
