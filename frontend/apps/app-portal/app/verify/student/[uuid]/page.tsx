'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

type Verification = {
  valid: boolean;
  student?: { photoUrl?: string | null; fullName: string; idNumber: string; schoolName: string; status: string };
};

export default function StudentVerificationPage() {
  const { uuid } = useParams<{ uuid: string }>();
  const [result, setResult] = useState<Verification | null>(null);

  useEffect(() => {
    const configuredBase = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/+$/, '');
    const base = /\/api\/v1$/i.test(configuredBase) ? configuredBase : `${configuredBase}/api/v1`;
    fetch(`${base}/public/student-verification/${encodeURIComponent(uuid)}`, { cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error(`Verification request failed: ${response.status}`);
        return response.json();
      })
      .then((payload) => setResult(payload?.data?.data ?? payload?.data ?? payload))
      .catch(() => setResult({ valid: false }));
  }, [uuid]);

  if (!result) return <main className="verify-shell">Checking student identity...</main>;

  return (
    <main className="verify-shell">
      <div className={`verify-card ${result.valid ? 'valid' : 'invalid'}`}>
        <div className="verify-mark">{result.valid ? '✓' : '!'}</div>
        <p className="eyebrow">Smart Tech secure verification</p>
        <h1>{result.valid ? 'Student identity verified' : 'Card not valid'}</h1>
        {result.student && (
          <div className="verify-profile">
            {result.student.photoUrl ? <img src={result.student.photoUrl} alt="Student" /> : <div className="verify-avatar">{result.student.fullName.charAt(0)}</div>}
            <h2>{result.student.fullName}</h2>
            <p>{result.student.idNumber}</p>
            <p>{result.student.schoolName}</p>
            <span>{result.student.status}</span>
          </div>
        )}
        <small>{result.valid ? 'This identity was verified against the school record.' : 'The student record could not be verified. Preview-only QR codes are not issued identities.'}</small>
      </div>
      <style>{`.verify-shell{min-height:100vh;background:#eef3f7;display:grid;place-items:center;padding:20px;color:#10243e}.verify-card{width:min(460px,100%);box-sizing:border-box;background:#fff;border-radius:22px;padding:34px;text-align:center;box-shadow:0 18px 50px #193d5b18}.verify-mark{width:52px;height:52px;border-radius:50%;display:grid;place-items:center;margin:0 auto 18px;font-size:28px;font-weight:800}.valid .verify-mark{background:#d9f4e6;color:#15804a}.invalid .verify-mark{background:#ffe4e0;color:#b42318}.verify-card h1{font-size:25px;margin:4px 0 24px}.verify-profile{border-top:1px solid #e5eaf1;padding-top:24px}.verify-profile img,.verify-avatar{width:96px;height:96px;border-radius:50%;object-fit:cover;margin:0 auto 14px}.verify-avatar{display:grid;place-items:center;background:#d9e5ef;color:#24557c;font-size:32px;font-weight:800}.verify-profile h2{margin:0 0 8px;font-size:20px}.verify-profile p{margin:4px 0;color:#5c7288}.verify-profile span{display:inline-block;margin-top:12px;padding:5px 10px;border-radius:999px;background:#edf2f7;font-size:12px;font-weight:700}.verify-card small{display:block;margin-top:24px;color:#718096;line-height:1.5}`}</style>
    </main>
  );
}
