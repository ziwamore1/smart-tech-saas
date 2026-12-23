'use client';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { studentApi, termApi, resultApi } from '@/lib/api';
import { checkEczEligibility, detectEczGradingSystem } from '@/lib/ecz-eligibility';
import { useSchoolSocket } from '@/lib/use-school-socket';
import { formatTermLabel } from '@/lib/term-utils';

export default function ParentResultsPage() {
  const [selectedChild, setSelectedChild] = useState<string | null>(null);
  const [selectedTermId, setSelectedTermId] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState(true);
  const queryClient = useQueryClient();

  // Real-time: refresh when results are published
  useSchoolSocket({
    'results:published': () => {
      queryClient.invalidateQueries({ queryKey: ['parent-results'] });
      queryClient.invalidateQueries({ queryKey: ['my-children'] });
    },
  });

  const { data: childrenData } = useQuery({
    queryKey: ['my-children'],
    queryFn: () => studentApi.getByParent('me').then(res => res.data),
    retry: false,
  });

  const { data: termsData } = useQuery<any>({
    queryKey: ['terms'],
    queryFn: () => termApi.getAll().then(res => res.data),
  });

  const children: any[] = (childrenData as any)?.data || childrenData || [];
  const terms: any[] = termsData?.data || termsData || [];

  useEffect(() => {
    if (children.length > 0 && !selectedChild) {
      setSelectedChild(children[0].id);
    }
  }, [children, selectedChild]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const { data: resultsData } = useQuery({
    queryKey: ['child-results', selectedChild, selectedTermId],
    queryFn: () => selectedChild && selectedTermId
      ? resultApi.getByStudent(selectedChild, selectedTermId).then(res => res.data)
      : Promise.resolve([]),
    enabled: !!selectedChild && !!selectedTermId,
  });

  const results = resultsData?.data || resultsData || [];
  const selectedChildData = children.find((c: any) => c.id === selectedChild);

  const getGradeColor = (score: number | null) => {
    if (score == null) return 'bg-amber-100 text-amber-800';
    if (score >= 75) return 'bg-green-100 text-green-800';
    if (score >= 60) return 'bg-blue-100 text-blue-800';
    if (score >= 50) return 'bg-yellow-100 text-yellow-800';
    return 'bg-red-100 text-red-800';
  };

  const getGrade = (result: any) => {
    if (result?.isAbsent) return result.absentCode || 'X';
    if (result?.grade) return result.grade;
    const score = result?.score ?? 0;
    if (score >= 75) return 'A';
    if (score >= 60) return 'B';
    if (score >= 50) return 'C';
    if (score >= 40) return 'D';
    return 'F';
  };

  const calculateAverage = () => {
    const scored = results.filter((r: any) => !r.isAbsent && r.score != null);
    if (scored.length === 0) return '0.0';
    const total = scored.reduce((sum: number, r: any) => sum + r.score, 0);
    return (total / scored.length).toFixed(1);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <div className="mb-6">
        <div className="flex items-center gap-2 text-sm text-gray-500 mb-2">
          <Link href="/parent" className="hover:text-blue-600">Dashboard</Link>
          <span>/</span>
          <span>Results</span>
        </div>
        <h1 className="text-3xl font-bold text-gray-900">Children&apos;s Results</h1>
        <p className="text-gray-600 mt-1">
          View academic results for your children
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        <div className="lg:col-span-1">
          <div className="bg-white rounded-xl p-6 shadow-sm sticky top-4">
            <h2 className="text-lg font-semibold mb-4">Select Child</h2>
            <div className="space-y-2 mb-6">
              {children.map((child) => (
                <button
                  key={child.id}
                  onClick={() => {
                    setSelectedChild(child.id);
                    setSelectedTermId(null);
                  }}
                  className={`w-full text-left p-3 rounded-lg transition-colors ${
                    selectedChild === child.id
                      ? 'bg-blue-50 border-2 border-blue-500'
                      : 'bg-gray-50 border-2 border-transparent hover:border-gray-300'
                  }`}
                >
                  <p className="font-medium">{child.firstName} {child.lastName}</p>
                  <p className="text-sm text-gray-500">{child.class?.name || 'Not assigned'}</p>
                </button>
              ))}
            </div>

            {selectedChild && (
              <>
                <h3 className="text-lg font-semibold mb-4">Select Term</h3>
                <div className="space-y-2">
                  {terms.map((term) => (
                    <button
                      key={term.id}
                      onClick={() => setSelectedTermId(term.id)}
                      className={`w-full text-left p-3 rounded-lg transition-colors ${
                        selectedTermId === term.id
                          ? 'bg-green-50 border-2 border-green-500'
                          : 'bg-gray-50 border-2 border-transparent hover:border-gray-300'
                      }`}
                    >
                      <p className="font-medium">{formatTermLabel(term)}</p>
                      <p className="text-xs text-gray-500">
                        {term.resultsLocked ? '✓ Results Published' : 'Results Pending'}
                      </p>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="lg:col-span-3">
          {!selectedChild ? (
            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="text-center py-12">
                <span className="text-6xl">{isDesktop ? '👈' : '👆'}</span>
                <h3 className="text-xl font-semibold mt-4">Select a Child</h3>
                <p className="text-gray-500 mt-2">
                  {isDesktop
                    ? 'Choose a child from the left to view their results.'
                    : 'Choose a child from the options above to view their results.'}
                </p>
              </div>
            </div>
          ) : !selectedTermId ? (
            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="text-center py-12">
                <span className="text-6xl">📅</span>
                <h3 className="text-xl font-semibold mt-4">Select a Term</h3>
                <p className="text-gray-500 mt-2">
                  Choose a term above to view results.
                </p>
              </div>
            </div>
          ) : results.length === 0 ? (
            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="text-center py-12">
                <span className="text-6xl">📭</span>
                <h3 className="text-xl font-semibold mt-4">No Results Available</h3>
                <p className="text-gray-500 mt-2">
                  Results for this term are not yet published.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="bg-white rounded-xl p-6 shadow-sm">
                <div className="flex justify-between items-start mb-6">
                  <div>
                    <h2 className="text-2xl font-bold text-gray-900">
                      {selectedChildData?.firstName} {selectedChildData?.lastName}
                    </h2>
                    <p className="text-gray-500">
                      {selectedChildData?.class?.name} - {terms.find((t: any) => t.id === selectedTermId)?.name}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm text-gray-500">Average Score</p>
                    <p className="text-3xl font-bold text-blue-600">{calculateAverage()}%</p>
                  </div>
                </div>

                  <div className="grid grid-cols-3 gap-4 mb-6">
                    <div className="bg-green-50 rounded-lg p-4 text-center">
                      <p className="text-sm text-gray-500">Highest</p>
                      <p className="text-xl font-bold text-green-600">
                        {Math.max(...results.filter((r: any) => !r.isAbsent && r.score != null).map((r: any) => r.score), 0).toFixed(1)}%
                      </p>
                    </div>
                    <div className="bg-red-50 rounded-lg p-4 text-center">
                      <p className="text-sm text-gray-500">Lowest</p>
                      <p className="text-xl font-bold text-red-600">
                        {Math.min(...results.filter((r: any) => !r.isAbsent && r.score != null).map((r: any) => r.score), 0).toFixed(1)}%
                      </p>
                    </div>
                    <div className="bg-purple-50 rounded-lg p-4 text-center">
                      <p className="text-sm text-gray-500">Subjects</p>
                      <p className="text-xl font-bold text-purple-600">{results.length}</p>
                    </div>
                  </div>

                  {(() => {
                    const eczSubjects = results.filter((r: any) => !r.isAbsent && r.score != null).map((r: any) => ({
                      name: r.subject?.name || 'Subject',
                      score: r.score,
                      grade: r.grade,
                      points: r.points,
                    }));
                    const ecz = checkEczEligibility(eczSubjects, {
                      gradingSystem: detectEczGradingSystem(selectedChildData?.class?.name),
                    });
                    const statusText =
                      ecz.status === 'UNIVERSITY' ? 'UNIVERSITY ELIGIBLE' : ecz.status === 'CERTIFICATE' ? 'CERTIFICATE ONLY' : 'NOT ELIGIBLE';
                    return (
                      <div className={`mt-4 p-4 rounded-lg border-2 ${ecz.universityEligible ? 'border-green-200 bg-green-50' : ecz.certificateAwarded ? 'border-sky-200 bg-sky-50' : 'border-amber-200 bg-amber-50'}`}>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="text-xl">{ecz.universityEligible ? '🎓' : ecz.certificateAwarded ? '📘' : '📋'}</span>
                            <div>
                              <h4 className={`font-semibold text-sm ${ecz.universityEligible ? 'text-green-800' : ecz.certificateAwarded ? 'text-sky-800' : 'text-amber-800'}`}>
                                ECZ University &amp; Certificate Eligibility
                              </h4>
                              <p className={`text-xs ${ecz.universityEligible ? 'text-green-700' : ecz.certificateAwarded ? 'text-sky-700' : 'text-amber-700'}`}>{ecz.details}</p>
                            </div>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${ecz.universityEligible ? 'bg-green-200 text-green-800' : ecz.certificateAwarded ? 'bg-sky-200 text-sky-800' : 'bg-amber-200 text-amber-800'}`}>
                            {statusText}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {ecz.bestSix.map((s) => (
                            <span key={s.name} className={`px-1.5 py-0.5 rounded text-xs border ${s.universityPassed ? 'border-green-200 text-green-700 bg-white' : s.passed ? 'border-sky-200 text-sky-700 bg-white' : 'border-red-200 text-red-700 bg-white'}`}>
                              {s.name}: Grade {s.grade} ({s.points} pts)
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                <div className="bg-white rounded-xl shadow-sm overflow-hidden">
                <div className="px-6 py-4 border-b">
                  <h3 className="text-lg font-semibold">Subject Results</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="text-left py-3 px-6 font-medium text-gray-700">Subject</th>
                        <th className="text-center py-3 px-4 font-medium text-gray-700">Score</th>
                        <th className="text-center py-3 px-4 font-medium text-gray-700">Grade</th>
                        <th className="text-center py-3 px-4 font-medium text-gray-700">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {results.map((result: any) => (
                        <tr key={result.id} className="hover:bg-gray-50">
                          <td className="py-4 px-6 font-medium text-gray-900">
                            {result.subject?.name || 'Subject'}
                          </td>
                          <td className="py-4 px-4 text-center">
                            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-sm font-bold bg-white border border-gray-200 text-gray-800">
                               {result.isAbsent ? result.absentCode || 'X' : `${result.score?.toFixed(1)}%`}
                            </span>
                          </td>
                          <td className="py-4 px-4 text-center">
                             <span className={`px-3 py-1 rounded-full font-bold ${getGradeColor(result.isAbsent ? null : result.score)}`}>
                              {getGrade(result)}
                            </span>
                          </td>
                          <td className="py-4 px-4 text-center">
                             <span className={`inline-flex items-center gap-1 text-sm font-medium ${result.isAbsent ? 'text-amber-700' : result.score >= 50 ? 'text-emerald-600' : 'text-red-600'}`}>
                               <span className={`w-2 h-2 rounded-full ${result.isAbsent ? 'bg-amber-500' : result.score >= 50 ? 'bg-emerald-500' : 'bg-red-500'}`} />
                               {result.isAbsent ? 'Absent' : result.score >= 50 ? 'Passed' : 'Needs Improvement'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-blue-50 rounded-xl p-6 border border-blue-200">
                <h3 className="font-semibold text-blue-800 mb-2">Contact School</h3>
                <p className="text-sm text-blue-700">
                  For concerns about your child&apos;s results, please contact the school directly or reach out to the class teacher.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
