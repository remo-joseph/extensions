// Utility functions for mapping user profile data to extension preferences

/**
 * Maps a profile subject to an extension subject value
 * @param {string[]} profileSubjects - Array of subject strings from user profile (e.g., ["Mathematics", "Science"])
 * @param {Array<{value: string, label: string}>} extensionSubjects - Extension SUBJECTS array
 * @returns {string|null} - Extension subject value or null if no match
 */
export function mapProfileSubjectToExtension(profileSubjects, extensionSubjects) {
  if (!profileSubjects || !profileSubjects.length) return null;

  const firstProfileSubject = profileSubjects[0];

  // Direct match check (case-insensitive)
  const directMatch = extensionSubjects.find(s =>
    s.value.toLowerCase() === firstProfileSubject.toLowerCase()
  );
  if (directMatch) return directMatch.value;

  // Fuzzy mapping for common variations
  const subjectMapping = {
    'math': 'Mathematics',
    'maths': 'Mathematics',
    'ela': 'English',
    'language arts': 'English',
    'reading': 'English',
    'writing': 'English',
    'languages': 'World Languages',
    'foreign languages': 'World Languages',
    'spanish': 'World Languages',
    'french': 'World Languages',
    'german': 'World Languages',
    'chinese': 'World Languages',
    'latin': 'World Languages',
    'cs': 'Computers',
    'computer science': 'Computers',
    'social science': 'Social Studies',
    'civics': 'Social Studies',
    'economics': 'Social Studies',
    'world history': 'History',
    'us history': 'History',
    'american history': 'History',
    'life science': 'Biology',
    'earth science': 'Science',
    'physical science': 'Physics',
    'pe': 'Physical Ed',
    'health': 'Physical Ed',
    'art': 'Arts',
    'music': 'Arts',
    'drama': 'Arts',
    'pd': 'Professional Development'
  };

  const normalized = firstProfileSubject.toLowerCase().trim();
  if (subjectMapping[normalized]) {
    return subjectMapping[normalized];
  }

  return null;
}

/**
 * Maps a grades array to an extension grade bracket
 * Uses the minimum grade in the range to determine bracket
 * @param {number[]|string[]} gradesArray - Array of grade numbers (e.g., [6, 7, 8, 9, 10, 11, 12])
 * @returns {string|null} - Grade bracket string or null if invalid
 */
export function mapGradesToBracket(gradesArray) {
  if (!gradesArray || !Array.isArray(gradesArray) || gradesArray.length === 0) return null;

  // Parse grades and filter out invalid values (NaN, negative, non-numbers)
  const validGrades = gradesArray
    .map(g => parseInt(g, 10))
    .filter(g => !isNaN(g) && g >= 0);

  if (validGrades.length === 0) return null;

  // Find the minimum grade to determine bracket
  const minGrade = Math.min(...validGrades);

  // Map to bracket based on minimum grade
  if (minGrade >= 1 && minGrade <= 5) return 'Elementary School';
  if (minGrade >= 6 && minGrade <= 8) return 'Middle School';
  if (minGrade >= 9 && minGrade <= 12) return 'High School';
  if (minGrade === 13) return 'University';
  if (minGrade === 14) return 'Professional Development';
  if (minGrade === 15) return 'Vocational Training';

  return null;
}
