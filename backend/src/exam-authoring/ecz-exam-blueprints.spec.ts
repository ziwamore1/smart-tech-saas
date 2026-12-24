import { candidateSectionMarks } from './blueprint.types';
import { getEczBlueprintPreset, listEczBlueprintPresets } from './ecz-exam-blueprints';

describe('ECZ blueprint presets', () => {
  it('covers every ECSEOL chapter and exposes candidate-valid section totals', () => {
    const presets = listEczBlueprintPresets();
    expect(presets).toHaveLength(28);
    expect(new Set(presets.map(item => item.chapter)).size).toBe(28);

    for (const summary of presets) {
      const preset = getEczBlueprintPreset(summary.name, summary.subjectCodes[0]);
      expect(preset).not.toBeNull();
      expect(preset?.structure.sections.reduce((sum, section) => sum + Number(section.totalMarks), 0)).toBe(preset?.totalMarks);
      expect(preset?.structure.sections.every(section => candidateSectionMarks(section) === Number(section.totalMarks))).toBe(true);
    }
  });

  it('prefers the specific Literature in Zambian Languages match over Zambian Languages', () => {
    expect(getEczBlueprintPreset('Literature in Zambian Languages', '1321')?.id).toBe('literature-zambian-1321');
    expect(getEczBlueprintPreset('Zambian Languages', '1211')?.id).toBe('zambian-languages-1211');
  });

  it('preserves ECZ unequal question marks, answer counts and task targets', () => {
    const biology = getEczBlueprintPreset('Biology', '4012');
    expect(biology?.structure.sections[0]).toMatchObject({ questionMarks: [10, 20, 20, 20], taskCounts: [2, 4, 4, 2] });
    const mathematics = getEczBlueprintPreset('Mathematics I', '2021');
    expect(mathematics?.structure.sections[1]).toMatchObject({ answerRule: 'ANY', requiredCount: 3, questionMarks: [20, 20, 20, 20] });
  });
});
