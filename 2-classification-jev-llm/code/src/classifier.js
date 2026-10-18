// A minimal traditional text classifier: Multinomial Naive Bayes with
// Laplace smoothing, trained on labelled examples. Uses unigram + bigram
// features over a stopword-filtered token stream. No external dependencies.
//
// It is intentionally simple and local: the point of the demo is that a
// task-specific classifier is trained once, runs offline, and needs
// retraining when the task changes.

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'else', 'of', 'to',
  'in', 'on', 'for', 'with', 'at', 'by', 'from', 'is', 'are', 'was', 'were',
  'be', 'been', 'being', 'it', 'its', 'this', 'that', 'these', 'those', 'i',
  'you', 'he', 'she', 'we', 'they', 'my', 'your', 'our', 'their', 'me', 'us',
  'him', 'her', 'them', 'do', 'does', 'did', 'have', 'has', 'had', 'can',
  'could', 'would', 'should', 'will', 'shall', 'not', 'no', 'yes', 'so', 'as',
  'am', 'very', 'just', 'about', 'into', 'out', 'up', 'down', 'over', 'under',
]);

function tokenize(text) {
  const words = (String(text).toLowerCase().match(/[a-z0-9]+/g) || []).filter(
    (w) => w.length >= 2 && !STOPWORDS.has(w),
  );
  const tokens = [...words];
  for (let i = 0; i < words.length - 1; i += 1) {
    tokens.push(`${words[i]}_${words[i + 1]}`);
  }
  return tokens;
}

export class NaiveBayesClassifier {
  constructor({ alpha = 1 } = {}) {
    this.alpha = alpha;
    this.trained = false;
  }

  train(examples, labels) {
    this.labels = labels;
    this.classCounts = {};
    this.termCounts = {};
    this.classTotals = {};
    this.vocab = new Set();
    this.totalDocs = 0;

    for (const ex of examples) {
      const c = ex.label;
      if (!labels.includes(c)) continue;
      this.totalDocs += 1;
      this.classCounts[c] = (this.classCounts[c] || 0) + 1;
      const tokens = tokenize(ex.text);
      this.termCounts[c] = this.termCounts[c] || {};
      for (const t of tokens) {
        this.termCounts[c][t] = (this.termCounts[c][t] || 0) + 1;
        this.classTotals[c] = (this.classTotals[c] || 0) + 1;
        this.vocab.add(t);
      }
    }

    this.vocabSize = this.vocab.size;
    this.logPrior = {};
    for (const c of labels) {
      const count = this.classCounts[c] || 0;
      this.logPrior[c] = Math.log(
        (count + this.alpha) / (this.totalDocs + this.alpha * labels.length),
      );
    }

    this.trained = true;
    this.trainedExamples = this.totalDocs;
    this.vocabularySize = this.vocabSize;
    return this;
  }

  logProb(tokens, c) {
    let score = this.logPrior[c];
    const termFreq = this.termCounts[c] || {};
    const classTotal = this.classTotals[c] || 0;
    for (const t of tokens) {
      const count = termFreq[t] || 0;
      score += Math.log(
        (count + this.alpha) / (classTotal + this.alpha * this.vocabSize),
      );
    }
    return score;
  }

  predict(text) {
    const tokens = tokenize(text);
    const scores = {};
    let maxScore = -Infinity;
    for (const c of this.labels) {
      const s = this.logProb(tokens, c);
      scores[c] = s;
      if (s > maxScore) maxScore = s;
    }

    const exps = {};
    let sum = 0;
    for (const c of this.labels) {
      exps[c] = Math.exp(scores[c] - maxScore);
      sum += exps[c];
    }

    const probabilities = {};
    for (const c of this.labels) probabilities[c] = exps[c] / sum;

    const label = this.labels.reduce(
      (best, c) => (probabilities[c] > probabilities[best] ? c : best),
      this.labels[0],
    );

    return { label, confidence: probabilities[label], probabilities };
  }
}

export function trainFromFile(taskId, examples) {
  const labels = [...new Set(examples.map((e) => e.label))];
  const model = new NaiveBayesClassifier().train(examples, labels);
  return { taskId, model, labels, exampleCount: examples.length };
}
