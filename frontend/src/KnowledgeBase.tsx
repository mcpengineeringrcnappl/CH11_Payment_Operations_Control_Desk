import { ArrowRight, BookOpen, Check, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ControlFlow } from './components';
import { topics, type Topic } from './learning';

export function KnowledgeBase() {
  const { topic: slug = 'about' } = useParams();
  const topic = topics.find(item => item.slug === slug);
  if (!topic) return <div className="empty"><h1>Topic not found</h1><Link to="/knowledge/about">About this Project</Link></div>;
  return <article className="knowledge-page"><div className="page-heading"><div><span className="eyebrow">Knowledge Base / Chapter 11</span><h1>{topic.label}</h1></div><BookOpen size={24} /></div><div className="learning-intro"><span className="eyebrow">Engineering notes</span><h2>{topic.title}</h2><p>{topic.summary}</p></div><ControlFlow /><div className={`learning-sections ${topic.slug === 'glossary' ? 'glossary' : ''}`}>{topic.sections.map((section, index) => <section key={section.title}><span className="section-index">{String(index + 1).padStart(2, '0')}</span><div><h3>{section.title}</h3><p>{section.body}</p>{section.code && <pre><code>{section.code}</code></pre>}</div></section>)}</div><div className="learning-footer"><div><strong>{topic.questions.length} questions</strong><p>Chapter 11 / {topic.label}</p></div><Link className="primary button-link" to={`/understanding?topic=${topic.slug}`}>Check My Understanding<ArrowRight size={16} /></Link></div></article>;
}

export function Quiz({ topic }: { topic: Topic }) {
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const score = topic.questions.filter((item, index) => item.correct === answers[index]).length;
  return <div className="quiz"><div className="quiz-heading"><span className="eyebrow">{topic.questions.length} questions / {topic.label}</span><h2>{submitted ? `${score} of ${topic.questions.length} correct` : 'Where would you draw the boundary?'}</h2><p aria-live="polite">{submitted ? 'Answers and explanations are shown below.' : `${Object.keys(answers).length} of ${topic.questions.length} answered`}</p></div>{topic.questions.map((item, index) => <fieldset className={`question ${submitted ? answers[index] === item.correct ? 'correct' : 'incorrect' : ''}`} key={item.question}><legend><span>{String(index + 1).padStart(2, '0')}</span>{item.question}</legend><div className="answer-options">{item.options.map((option, optionIndex) => <label key={option} className={answers[index] === optionIndex ? 'selected' : ''}><input type="radio" name={`question-${index}`} checked={answers[index] === optionIndex} disabled={submitted} onChange={() => setAnswers(current => ({ ...current, [index]: optionIndex }))} /><span>{option}</span>{submitted && item.correct === optionIndex && <Check size={17} />}</label>)}</div>{submitted && <p className="answer-explanation"><strong>{answers[index] === item.correct ? 'Correct.' : `Answer: ${item.options[item.correct]}.`}</strong> {item.explanation}</p>}</fieldset>)}<div className="quiz-actions">{submitted ? <button className="secondary" onClick={() => { setAnswers({}); setSubmitted(false); }}><RotateCcw size={16} />Try again</button> : <button className="primary" disabled={Object.keys(answers).length !== topic.questions.length} onClick={() => setSubmitted(true)}>Check answers<ArrowRight size={16} /></button>}<span>{topic.questions.length} questions in this topic</span></div></div>;
}

export function Understanding() {
  const [params, setParams] = useSearchParams();
  const topic = topics.find(item => item.slug === params.get('topic')) ?? topics[0];
  return <article className="knowledge-page"><div className="page-heading"><div><span className="eyebrow">Knowledge Base / Self-assessment</span><h1>Check My Understanding</h1></div></div><label className="topic-select">Learning topic<select value={topic.slug} onChange={event => setParams({ topic: event.target.value })}>{topics.map(item => <option key={item.slug} value={item.slug}>{item.label} / {item.questions.length} questions</option>)}</select></label><Quiz key={topic.slug} topic={topic} /></article>;
}