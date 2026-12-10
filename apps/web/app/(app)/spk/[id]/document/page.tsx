import { SpkDocumentPage } from '../../../../../components/spk/SpkDocumentPage';

// TASK-212 (DEC-172 [B4], [S13]): SPKDocument, the printable one-page SPK document.
export default async function SpkDocumentRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SpkDocumentPage id={Number(id)} />;
}
