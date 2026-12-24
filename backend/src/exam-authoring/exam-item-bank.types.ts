import { DiagramSpec } from './exam-diagram-renderer';
import { SubjectFamily } from './exam-subject-profiles';

export interface BankTask {
  prompt: string;
  answer: string;
  criterion: string;
  marks: number;
  alternatives?: string[];
  diagram?: DiagramSpec;
}

export interface BankItem {
  family: SubjectFamily;
  topic?: string;
  keywords: string[];
  subtopic: string;
  stem: string;
  competency: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  bloomLevel: string;
  tasks: BankTask[];
  quick?: boolean;
  distractors?: string[];
}
