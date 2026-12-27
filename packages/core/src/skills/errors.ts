/** Why a skill's file was not passed on although the server sent it. */
export type SkillFileProblem =
  /** Its size, digest or frontmatter is not what the server listed. */
  | 'mismatch'
  /** It holds one of the server's secret values. */
  | 'secret';

export class SkillFileError extends Error {
  constructor(readonly problem: SkillFileProblem) {
    super(
      problem === 'secret'
        ? 'it holds a secret value of this server'
        : 'it does not match what the server listed',
    );
    this.name = 'SkillFileError';
  }
}
