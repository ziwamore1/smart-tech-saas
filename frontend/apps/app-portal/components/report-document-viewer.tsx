'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { reportEngineApi } from '@/lib/api';
import { toast } from 'sonner';

interface ReportDocumentViewerProps {
  report: any;
  onClose: () => void;
}

function detectMobileDevice() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(max-width: 768px)').matches ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  );
}

export function ReportDocumentViewer({ report, onClose }: ReportDocumentViewerProps) {
  const [isMobile] = useState(detectMobileDevice);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [htmlPreview, setHtmlPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pdfObjectUrlRef = useRef<string | null>(null);
  const iframeRef = useCallback((node: HTMLIFrameElement | null) => {
    // keep a reference for print without causing re-renders
    (window as any).__reportManagerIframe = node;
  }, []);

  const isReportCard = report?.reportType === 'REPORT_CARD';
  const canRenderMobileReportCard = isReportCard && Boolean(report?.studentId && report?.termId);

  useEffect(() => {
    let cancelled = false;

    const loadPdf = async () => {
      const res = await reportEngineApi.downloadReport(report.id);
      if (cancelled) return null;
      const blob = res.data instanceof Blob ? res.data : new Blob([res.data]);
      const objectUrl = URL.createObjectURL(blob);
      pdfObjectUrlRef.current = objectUrl;
      setPdfUrl(objectUrl);
      return objectUrl;
    };

    const loadHtmlPreview = async () => {
      const res = await reportEngineApi.previewReportCard({
        studentId: report.studentId,
        termId: report.termId,
        examType: report?.metadata?.examType || 'END_TERM',
        ...(report?.templateId ? { templateId: report.templateId } : {}),
      });
      if (cancelled) return null;
      const html = res.data?.html || res.data?.data?.html;
      if (!html) throw new Error('Preview could not be rendered.');
      setHtmlPreview(html);
      return html;
    };

    setPdfUrl(null);
    setHtmlPreview(null);
    setError(null);
    setLoading(true);

    (async () => {
      try {
        if (isMobile && canRenderMobileReportCard) {
          let htmlError: any = null;
          let pdfError: any = null;
          const pdfTask = loadPdf().catch((err) => {
            pdfError = err;
            return null;
          });
          const htmlTask = loadHtmlPreview().catch((err) => {
            htmlError = err;
            return null;
          });
          const html = await htmlTask;
          if (cancelled) return;
          if (!html) {
            const pdf = await pdfTask;
            if (cancelled) return;
            if (!pdf) throw htmlError || pdfError || new Error('Failed to load report preview.');
            toast.error('Preview unavailable. Use Open or Download to view the PDF.');
          }
        } else {
          await loadPdf();
        }
      } catch (e: any) {
        if (cancelled) return;
        setError(e?.response?.data?.message || e?.message || 'Failed to load report preview.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (pdfObjectUrlRef.current) {
        URL.revokeObjectURL(pdfObjectUrlRef.current);
        pdfObjectUrlRef.current = null;
      }
      (window as any).__reportManagerIframe = null;
    };
  }, [report.id, report.studentId, report.termId, report.templateId, report?.metadata?.examType, isMobile, canRenderMobileReportCard]);

  const handleDownload = () => {
    if (!pdfUrl) {
      toast.error('Report is still loading');
      return;
    }
    const a = document.createElement('a');
    a.href = pdfUrl;
    a.download = report.fileName || 'report.pdf';
    a.click();
  };

  const handlePrint = () => {
    const iframe = (window as any).__reportManagerIframe as HTMLIFrameElement | null;
    if (iframe?.contentWindow) {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    } else {
      toast.error('Report is still loading');
    }
  };

  const handleOpenNativeViewer = () => {
    if (!pdfUrl) {
      toast.error('Report is still loading');
      return;
    }
    const opened = window.open(pdfUrl, '_blank', 'noopener,noreferrer');
    if (!opened) toast.error('Allow pop-ups to view this document.');
  };

  const showMobileHtmlPreview = isMobile && Boolean(htmlPreview);
  const showDesktopPdfPreview = !isMobile && Boolean(pdfUrl);
  const showMobileFallback = !isMobile ? false : !htmlPreview;
  const hasPrintableContent = isMobile ? Boolean(htmlPreview) : Boolean(pdfUrl);
  const showErrorState = !loading && Boolean(error) && !htmlPreview && !pdfUrl;

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-gray-900">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-3 bg-gray-900 border-b border-gray-700">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-500/20 flex items-center justify-center flex-shrink-0">
            <i className="fas fa-file-pdf text-indigo-400" />
          </div>
          <div className="min-w-0">
            <div className="text-white font-semibold text-sm truncate">{report.title}</div>
            <div className="text-gray-400 text-xs truncate">{report.fileName}</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            onClick={handleOpenNativeViewer}
            disabled={!pdfUrl}
            className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-medium disabled:opacity-50 flex items-center gap-2"
            title="Open in your device PDF viewer"
          >
            <i className="fas fa-external-link-alt" /> <span className="hidden sm:inline">Open</span>
          </button>
          <button
            onClick={handlePrint}
            disabled={!hasPrintableContent}
            className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-gray-700 hover:bg-gray-600 text-white text-xs sm:text-sm font-medium disabled:opacity-50 flex items-center gap-2"
          >
            <i className="fas fa-print" /> Print
          </button>
          <button
            onClick={handleDownload}
            disabled={!pdfUrl}
            className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-medium disabled:opacity-50 flex items-center gap-2"
          >
            <i className="fas fa-download" /> Download
          </button>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-gray-700 hover:bg-gray-600 text-white flex items-center justify-center"
            title="Close"
          >
            <i className="fas fa-times" />
          </button>
        </div>
      </div>

      <div className="flex-1 relative bg-gray-800">
        {loading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-300">
            <i className="fas fa-spinner fa-spin text-3xl mb-3" />
            <p>Loading report...</p>
          </div>
        )}
        {showErrorState && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-300 px-6 text-center">
            <i className="fas fa-exclamation-triangle text-3xl mb-3 text-yellow-500" />
            <p>{error}</p>
          </div>
        )}
        {!loading && !showErrorState && showMobileHtmlPreview && (
          <iframe
            ref={iframeRef}
            srcDoc={htmlPreview!}
            className="w-full h-full min-h-[70vh] bg-white"
            title={report.title}
          />
        )}
        {!loading && !showErrorState && showDesktopPdfPreview && (
          <iframe
            ref={iframeRef}
            src={pdfUrl!}
            className="w-full h-full min-h-[70vh]"
            title={report.title}
          />
        )}
        {!loading && !showErrorState && showMobileFallback && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-300 px-6 text-center">
            <div className="w-16 h-16 rounded-2xl bg-indigo-500/20 flex items-center justify-center mb-4">
              <i className="fas fa-file-pdf text-2xl text-indigo-400" />
            </div>
            <h3 className="text-white font-semibold text-base mb-2">PDF preview is not supported on this mobile browser</h3>
            <p className="text-sm text-gray-400 max-w-md mb-5">
              Open or download the file to view it in your device&apos;s PDF viewer.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                onClick={handleOpenNativeViewer}
                disabled={!pdfUrl}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium disabled:opacity-50 flex items-center gap-2"
              >
                <i className="fas fa-external-link-alt" /> Open PDF
              </button>
              <button
                onClick={handleDownload}
                disabled={!pdfUrl}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-50 flex items-center gap-2"
              >
                <i className="fas fa-download" /> Download PDF
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
