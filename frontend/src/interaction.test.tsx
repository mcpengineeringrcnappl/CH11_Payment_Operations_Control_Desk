import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { ControlFlow, ErrorNotice } from './components';
import { Quiz } from './KnowledgeBase';
import { topics } from './learning';

describe('Operational and learning interactions', () => {
  it('requires seven answers and scores/reset correctly', () => {
    const topic = topics[0];
    render(<Quiz topic={topic} />);
    expect(screen.getByRole('button', { name: 'Check answers' })).toBeDisabled();
    topic.questions.forEach((question, index) => fireEvent.click(within(screen.getAllByRole('group')[index]).getByRole('radio', { name: question.options[question.correct] })));
    fireEvent.click(screen.getByRole('button', { name: 'Check answers' }));
    expect(screen.getByText('7 of 7 correct')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('0 of 7 answered')).toBeInTheDocument();
  });
  it('preserves correlation and does not offer retry for policy denial', () => {
    render(<ErrorNotice error={new ApiError('Independent checker required', 'separation_of_duties', 'trace-test', false)} retry={() => {}} />);
    expect(screen.getByRole('alert')).toHaveTextContent('trace-test');
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });
  it('labels the complete control infographic', () => {
    render(<ControlFlow />);
    expect(screen.getByRole('img', { name: /Controlled action flow/ })).toBeInTheDocument();
    expect(screen.getByText('Different authorized actor')).toBeInTheDocument();
  });
});