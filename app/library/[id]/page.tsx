import SavedWorksheet from "./SavedWorksheet";

export default async function LibraryItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SavedWorksheet id={id} />;
}
