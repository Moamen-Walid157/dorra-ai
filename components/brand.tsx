type BrandProps = {
  className?: string;
  alt?: string;
};

export function BrandLogo({ className = "", alt = "Dorra" }: BrandProps) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className={`brand-logo ${className}`.trim()} src="/brand/logo.svg" alt={alt} draggable={false} />
  );
}
